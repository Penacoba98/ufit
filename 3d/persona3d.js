// Persona 3D de Ufit: un modelo humano que reproduce los mismos movimientos que el monigote.
// Recibe cada fotograma los puntos 2D del monigote (cadera, hombro, codo, muñeca, rodilla, tobillo, pie)
// y orienta los huesos del modelo para que, vistos de lado (o de frente), caigan exactamente en esos puntos.
// Así la persona encaja con los bancos, barras y poleas que se dibujan detrás.

const L_UA = 28, L_FA = 26, L_TH = 40, L_SH = 38, L_TRUNK = 46, L_FOOT = 9;

export async function crear(base, file = 'chica.glb') {
  const THREE = await import(base + 'three.module.min.js');
  const { GLTFLoader } = await import(base + 'GLTFLoader.js');
  const gltf = await new GLTFLoader().loadAsync(base + file);
  const V = THREE.Vector3, Q = THREE.Quaternion;

  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a7f78, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.9); sun.position.set(120, 260, 380); scene.add(sun);
  const back = new THREE.DirectionalLight(0xffffff, .55); back.position.set(-200, 80, -300); scene.add(back);
  const camera = new THREE.OrthographicCamera(-100, 100, 75, -75, 1, 4000);
  camera.position.set(0, 0, 1500);

  const root = new THREE.Group(); scene.add(root);
  const model = gltf.scene; root.add(model);

  const byName = {};
  model.traverse(o => { if (o.isBone || /^mixamorig/.test(o.name)) byName[o.name.replace(/^mixamorig:?/, '')] = o; });
  const b = n => byName[n];
  const SIDES = ['Right', 'Left'];

  // Escala: largo de pierna del modelo = largo de pierna del monigote
  model.updateMatrixWorld(true);
  const wp = (o, v = new V()) => o.getWorldPosition(v);
  const legLen = wp(b('LeftUpLeg')).distanceTo(wp(b('LeftLeg'))) + wp(b('LeftLeg')).distanceTo(wp(b('LeftFoot')));
  model.scale.multiplyScalar((L_TH + L_SH) / legLen);
  model.updateMatrixWorld(true);

  // Mismas proporciones que el monigote (la malla se estira un poco con los huesos)
  const setLen = (child, L) => { const ws = child.parent.getWorldScale(new V()).x; child.position.setLength(L / ws); };
  for (const s of SIDES) {
    setLen(b(s + 'ForeArm'), L_UA); setLen(b(s + 'Hand'), L_FA);
    setLen(b(s + 'Leg'), L_TH); setLen(b(s + 'Foot'), L_SH);
  }
  for (let it = 0; it < 4; it++) {
    model.updateMatrixWorld(true);
    const hy = (wp(b('LeftUpLeg')).y + wp(b('RightUpLeg')).y) / 2, ay = (wp(b('LeftArm')).y + wp(b('RightArm')).y) / 2;
    const k = L_TRUNK / (ay - hy);
    for (const n of ['Spine', 'Spine1', 'Spine2']) b(n).position.multiplyScalar(k);
  }
  model.updateMatrixWorld(true);

  // Datos de reposo (pose en T, mirando a +Z, izquierda en +X)
  const AIM = [];
  const restLocal = new Map();
  model.traverse(o => { if (o.isBone) restLocal.set(o, o.quaternion.clone()); });
  const rootInv = new Q();
  const addAim = (name, childName, pitRest) => {
    const bone = b(name), child = b(childName);
    const a = wp(child).sub(wp(bone)).normalize();
    const p = pitRest.clone().addScaledVector(a, -pitRest.dot(a)).normalize();
    const qr = bone.getWorldQuaternion(new Q());
    AIM.push({ name, bone, a, p, qr });
  };
  const Zp = new V(0, 0, 1), Zn = new V(0, 0, -1), Yp = new V(0, 1, 0);
  addAim('Hips', 'Spine', Zp); addAim('Spine', 'Spine1', Zp); addAim('Spine1', 'Spine2', Zp); addAim('Spine2', 'Neck', Zp);
  addAim('Neck', 'Head', Zp); addAim('Head', 'HeadTop_End', Zp);
  for (const s of SIDES) {
    addAim(s + 'UpLeg', s + 'Leg', Zn); addAim(s + 'Leg', s + 'Foot', Zn); addAim(s + 'Foot', s + 'ToeBase', Yp); addAim(s + 'ToeBase', s + 'Toe_End', Yp);
    addAim(s + 'Arm', s + 'ForeArm', Zp); addAim(s + 'ForeArm', s + 'Hand', Zp); addAim(s + 'Hand', s + 'HandMiddle1', Zp);
  }
  const aimOf = Object.fromEntries(AIM.map(x => [x.name, x]));

  // Mano cerrada (agarre)
  const FING = []; let FAX = new V(0, 0, 1), FANG = 1.1;
  for (const s of SIDES) for (const f of ['Index', 'Middle', 'Ring', 'Pinky']) for (const i of [1, 2, 3]) if (b(s + 'Hand' + f + i)) FING.push(b(s + 'Hand' + f + i));

  // Materiales y zonas musculares (por hueso dominante y cara delante/detrás en reposo)
  let body = null, joints = null;
  let hair = null; const LOGOS = [];
  model.traverse(o => { if (o.isSkinnedMesh) { if (/Joints/i.test(o.name) || /Joints/i.test(o.material.name)) joints = o; else if (/Hair/i.test(o.name) || /Hair/i.test(o.material.name)) hair = o; else if (!body || o.name === 'Body') body = o; } });
  if (!body) model.traverse(o => { if (o.isSkinnedMesh && !body) body = o; });
  const hipY = (wp(b('LeftUpLeg')).y + wp(b('RightUpLeg')).y) / 2, armY = (wp(b('LeftArm')).y + wp(b('RightArm')).y) / 2;
  const zone = (() => {
    const g = body.geometry, pos = g.attributes.position, nor = g.attributes.normal, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
    const bones = body.skeleton.bones.map(x => x.name.replace(/^mixamorig:?/, ''));
    const mw = body.matrixWorld, nm = new THREE.Matrix3().getNormalMatrix(mw);
    const out = new Array(pos.count), p = new V(), n = new V();
    const sh = { Left: wp(b('LeftArm')), Right: wp(b('RightArm')) }, el = { Left: wp(b('LeftForeArm')), Right: wp(b('RightForeArm')) };
    for (let i = 0; i < pos.count; i++) {
      let bi = 0, bw = -1; for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > bw) { bw = w; bi = si.getComponent(i, k); } }
      const name = bones[bi] || ''; p.fromBufferAttribute(pos, i).applyMatrix4(mw); n.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize();
      const side = name.startsWith('Left') ? 'Left' : 'Right', bare = name.replace(/^(Left|Right)/, '');
      let z = '';
      if (bare === 'Arm') { const t = (Math.abs(p.x) - Math.abs(sh[side].x)) / Math.max(1, Math.abs(el[side].x) - Math.abs(sh[side].x)); z = t < .3 ? 'ho' : n.z > .15 ? 'bi' : n.z < -.15 ? 'tc' : (n.y < 0 ? 'bi' : 'tc'); }
      else if (bare === 'Shoulder') z = n.y > .45 || (n.z < -.2 && p.y > armY - 2) ? 'tp' : Math.abs(p.x) > Math.abs(sh[side].x) - 4 ? 'ho' : n.z > 0 ? 'pe' : 'tp';
      else if (bare === 'ForeArm' || bare === 'Hand' || /Hand(Index|Middle|Ring|Pinky|Thumb)/.test(bare)) z = bare === 'ForeArm' ? 'an' : '';
      else if (name === 'Neck') z = n.z < .1 ? 'tp' : '';
      else if (name === 'Spine2') z = n.z > .2 ? (p.y > armY - 17 ? 'pe' : 'ab') : n.z < -.15 ? (p.y > armY - 3 ? 'tp' : 'es') : (p.y > armY - 17 ? 'pe' : 'es');
      else if (name === 'Spine1') z = n.z > .15 ? (p.y > armY - 15 ? 'pe' : 'ab') : n.z < -.1 ? 'es' : 'ab';
      else if (name === 'Spine') z = n.z > 0 ? 'ab' : 'es';
      else if (name === 'Hips') z = n.z < -.1 ? (p.y < hipY + 3 ? 'gl' : 'es') : (p.y > hipY + 4 ? 'ab' : '');
      else if (bare === 'UpLeg') z = n.z < -.1 && p.y > hipY - 13 ? 'gl' : n.z > 0 ? 'cu' : 'fe';
      else if (bare === 'Leg') z = n.z < -.05 ? 'ge' : '';
      out[i] = z;
    }
    return out;
  })();
  // Modelo realista (con textura de piel y ropa): se conserva y el músculo se tiñe encima.
  const real = !!body.material.map;
  // Persona con ropa (chica / chico): la ropa se dibuja píxel a píxel en el sombreador a partir de la postura de reposo
  // y de las zonas continuas del archivo (brazo, pierna, pie, cabeza), así los bordes quedan limpios
  const UF = body.userData && body.userData.ufit, ropa = !real && !!UF;
  let matBody;
  if (real) { matBody = body.material.clone(); matBody.vertexColors = true; matBody.metalness = 0; matBody.metalnessMap = null; matBody.roughness = .75; matBody.roughnessMap = null; matBody.needsUpdate = true; }
  else matBody = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: ropa ? .78 : .62, metalness: ropa ? 0 : .04 });
  body.material = matBody;
  // En el realista y en la ropa el color va con un peso (canal alfa): el músculo se mezcla encima en vez de multiplicarse
  const CH = real || ropa ? 4 : 3;
  const colors = new Float32Array(body.geometry.attributes.position.count * CH);
  body.geometry.setAttribute('color', new THREE.BufferAttribute(colors, CH));
  if (ropa) vestir();
  if (real) matBody.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', '#if defined( USE_COLOR_ALPHA )\n diffuseColor.rgb = mix( diffuseColor.rgb, vColor.rgb, vColor.a );\n#elif defined( USE_COLOR )\n diffuseColor.rgb *= vColor;\n#endif'); };
  const matJoint = new THREE.MeshStandardMaterial({ color: 0x1b2148, roughness: .5, metalness: .1 });
  if (joints) joints.material = matJoint;
  model.traverse(o => { if (o.isMesh) o.frustumCulled = false; });
  let lastKey = '';
  // vecinos de cada vértice (para suavizar el contorno del músculo marcado)
  let NB = null;
  if (ropa) { const ix = body.geometry.index.array, n = body.geometry.attributes.position.count, sets = Array.from({ length: n }, () => new Set());
    for (let i = 0; i < ix.length; i += 3) { const a = ix[i], b_ = ix[i + 1], c = ix[i + 2]; sets[a].add(b_).add(c); sets[b_].add(a).add(c); sets[c].add(a).add(b_); }
    // vértices en la misma posición (costuras de la malla) se tratan como vecinos
    const key = new Map(), P = body.geometry.attributes.position;
    for (let i = 0; i < n; i++) { const k = P.getX(i).toFixed(4) + ',' + P.getY(i).toFixed(4) + ',' + P.getZ(i).toFixed(4); const o = key.get(k); if (o !== undefined) { sets[i].add(o); sets[o].add(i); for (const q of sets[o]) sets[i].add(q); } else key.set(k, i); }
    NB = sets.map(x => Int32Array.from(x)); }
  const suave = m => { let a = Float32Array.from(m); for (let it = 0; it < 3; it++) { const b_ = new Float32Array(a.length); for (let i = 0; i < a.length; i++) { let s_ = a[i] * 2, w = 2; for (const j of NB[i]) { s_ += a[j]; w++; } b_[i] = s_ / w; } a = b_; } return a; };
  const paint = (mus, cBase, cMus, cJoint) => {
    const key = [...mus].sort().join() + cBase + cMus + cJoint; if (key === lastKey) return; lastKey = key;
    const A = new THREE.Color(cBase), M = new THREE.Color(cMus);
    const mk = NB ? suave(zone.map(z => z && mus.has(z) ? 1 : 0)) : null;
    for (let i = 0; i < zone.length; i++) {
      const on = zone[i] && mus.has(zone[i]), o = i * CH;
      const c = on || real || ropa ? M : A; colors[o] = c.r; colors[o + 1] = c.g; colors[o + 2] = c.b;
      if (ropa) { colors[o] = M.r; colors[o + 1] = M.g; colors[o + 2] = M.b; colors[o + 3] = mk[i]; continue; }
      if (CH === 4) colors[o + 3] = on ? .72 : 0;
    }
    body.geometry.attributes.color.needsUpdate = true; matJoint.color.set(cJoint);
  };

  // Ropa, músculo marcado (con contorno suavizado) y logo de Ufit en camiseta y pantalón
  function vestir() {
    const tex = new THREE.TextureLoader().load(base + 'logo.png'); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const [shY, neckY, hipY0, kneeY] = UF.y, [ankY, neckZ] = UF.y2;
    const H = shY - hipY0, ch = H * .16, ty = (hipY0 - kneeY) * .2;
    const v3_ = a => new THREE.Vector3(a[0], a[1], a[2]), c3 = a => new THREE.Vector3(a[0], a[1], a[2]);
    const U = {
      uLogo: { value: tex }, uSex: { value: UF.sexo },
      uY: { value: new THREE.Vector4(...UF.y) }, uY2: { value: new THREE.Vector4(...UF.y2) },
      uSL: { value: v3_(UF.sl) }, uEL: { value: v3_(UF.el) },
      uSkin: { value: c3(UF.skin) }, uTop: { value: c3(UF.top) }, uLeg: { value: c3(UF.leg) }, uShoe: { value: c3(UF.shoe) }, uSole: { value: c3(UF.sole) },
      uC: { value: new THREE.Vector4(0, shY - H * .23, ch * .5 * 176 / 300, ch * .5) },
      uT: { value: new THREE.Vector4(hipY0 - (hipY0 - kneeY) * .38, UF.hipZ || 0, ty * .5 * 176 / 300, ty * .5) } };
    matBody.onBeforeCompile = sh_ => {
      Object.assign(sh_.uniforms, U);
      sh_.vertexShader = sh_.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 ufw; varying vec3 vBP; varying vec3 vBN; varying vec4 vUF;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBP = position; vBN = normal; vUF = ufw;');
      sh_.fragmentShader = sh_.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vBP; varying vec3 vBN; varying vec4 vUF;
uniform sampler2D uLogo; uniform vec4 uC; uniform vec4 uT; uniform float uSex; uniform vec4 uY; uniform vec4 uY2; uniform vec3 uSL; uniform vec3 uEL;
uniform vec3 uSkin; uniform vec3 uTop; uniform vec3 uLeg; uniform vec3 uShoe; uniform vec3 uSole;
vec3 ropaCol() {
  vec3 n = normalize(vBN); float ax = abs(vBP.x), y = vBP.y;
  float shY = uY.x, neckY = uY.y, hipY = uY.z, kneeY = uY.w, ankY = uY2.x, nz = uY2.y;
  float arm = vUF.x, leg = vUF.y, foot = vUF.z, head = vUF.w;
  vec3 v = uEL - uSL; float t = dot(vec3(ax, y, vBP.z) - uSL, v) / dot(v, v);
  if (foot > .5 || (leg > .5 && y < ankY + .035)) return y < .022 ? uSole : uShoe;
  float waist = hipY + .05;
  // pantalón: mallas largas (chica) o pantalón corto (chico)
  if (y < waist && arm < .5 && head < .5) {
    if (uSex > .5) return y > ankY + .045 ? uLeg : uSkin;
    if (leg > .5 && y < kneeY + .09) return y < ankY + .09 ? uSole : uSkin;
    return uLeg;
  }
  // camiseta normal de manga corta y cuello redondo (los dos)
  if (arm > .5) return t < .42 ? uTop : uSkin;
  float collar = neckY - .03 - .03 * max(0., (vBP.z - nz) / .08);
  float rN = length(vec2(ax, (vBP.z - nz) * .9));
  if (head < .5 && (y < collar || rN > .07)) return uTop;
  return uSkin;
}`)
        .replace('#include <color_fragment>', `diffuseColor.rgb = ropaCol();
#if defined( USE_COLOR_ALPHA )
  diffuseColor.rgb = mix(diffuseColor.rgb, vColor.rgb, .72 * smoothstep(.38, .55, vColor.a));
#endif
  vec4 lg = vec4(0.);
  if (vBN.z > .15 && abs(vBP.x - uC.x) < uC.z && abs(vBP.y - uC.y) < uC.w) lg = texture2D(uLogo, vec2((vBP.x - uC.x) / (2. * uC.z) + .5, (vBP.y - uC.y) / (2. * uC.w) + .5));
  float sx = sign(vBP.x);
  if (vBN.x * sx > .08 && abs(vBP.z - uT.y) < uT.z && abs(vBP.y - uT.x) < uT.w) lg = texture2D(uLogo, vec2(-(vBP.z - uT.y) * sx / (2. * uT.z) + .5, (vBP.y - uT.x) / (2. * uT.w) + .5));
  diffuseColor.rgb = mix(diffuseColor.rgb, lg.rgb, lg.a);`);
    };
    matBody.needsUpdate = true;
  }

  // Pose
  const tmpQ = new Q(), tmpQ2 = new Q(), m1 = new THREE.Matrix4(), m2 = new THREE.Matrix4();
  const basisQ = (a, p) => { const c = new V().crossVectors(a, p); return new Q().setFromRotationMatrix(m1.makeBasis(a, p, c)); };
  for (const x of AIM) { x.Br = basisQ(x.a, x.p); x.BrInv = x.Br.clone().invert(); }
  const orth = (p, a) => { const r = p.clone().addScaledVector(a, -p.dot(a)); return r.lengthSq() > 1e-4 ? r.normalize() : null; };
  const pick = (a, ...cands) => { for (const c of cands) { if (!c) continue; const r = orth(c, a); if (r && c.clone().addScaledVector(a, -c.dot(a)).length() > .2) return r; } return orth(new V(1, 0, 0), a) || orth(new V(0, 1, 0), a); };
  const setAim = (name, aModel, pModel, rootQ) => {
    const x = aimOf[name]; if (!x || !aModel) return;
    const a = aModel.clone().normalize(), p = pick(a, pModel);
    const R = basisQ(a, p).multiply(x.BrInv);                    // rotación de reposo -> deseada (espacio del modelo)
    const qw = rootQ.clone().multiply(R).multiply(x.qr);          // orientación mundial deseada
    x.bone.parent.getWorldQuaternion(tmpQ);
    x.bone.quaternion.copy(tmpQ.invert().multiply(qw));
    x.bone.updateMatrixWorld(true);
  };

  const v3 = (x, y, z) => new V(x, y, z);
  const st = { P: null };
  function pose(P, q, front, rot) {
    model.traverse(o => { if (o.isBone && restLocal.has(o)) o.quaternion.copy(restLocal.get(o)); });
    root.position.set(0, 0, 0);
    root.rotation.set(0, (front ? 0 : Math.PI / 2) + rot, 0);
    root.updateMatrixWorld(true);
    const rootQ = root.quaternion.clone();
    const d = (A, B, al = 1, out = 0) => {           // dirección 2D (y hacia abajo) -> dirección en el modelo
      const dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy) || 1;
      if (front) return v3(dx / L, -dy / L, 0);
      const k = Math.min(1, al), lat = Math.sqrt(Math.max(0, 1 - k * k));
      return v3(out * lat, -dy / L * k, dx / L * k);
    };
    const trunk = d(P.H, P.S);
    // pecho: perpendicular al tronco y hacia delante (de perfil es el tronco girado 90°)
    function chestFor(t) { return front ? v3(0, 0, 1) : v3(0, -t.z, t.y); }
    for (const n of ['Hips', 'Spine', 'Spine1', 'Spine2']) setAim(n, trunk, chestFor(trunk), rootQ);
    const neckDir = d(P.S, P.Hd); setAim('Neck', neckDir, chestFor(neckDir), rootQ); setAim('Head', neckDir, chestFor(neckDir), rootQ);
    // lados: de perfil el brazo/pierna "cercano" (ua, th) es el derecho; de frente, el de la derecha de la pantalla es el izquierdo
    const near = front ? 'Left' : 'Right', far = front ? 'Right' : 'Left';
    const limbs = [[near, P.S, P.E, P.W, P.H, P.K, P.A, P.F, q.al ?? 1, front ? 1 : -1, front ? P.Sr : null, front ? P.Hr : null],
                   [far, P.S, P.E2, P.W2, P.H, P.K2, P.A2, P.F2, q.al2 ?? q.al ?? 1, front ? -1 : 1, front ? P.Sl : null, front ? P.Hl : null]];
    const back = chestFor(trunk).negate();
    for (const [s, S, E, W, H, K, A, F, al, out, Sx, Hx] of limbs) {
      const up = d(Hx || H, K), lo = d(K, A), ft = d(A, F);
      setAim(s + 'UpLeg', up, pick(up, lo.clone().addScaledVector(up, -lo.dot(up)).length() > .15 ? lo : null, back, trunk.clone().negate()), rootQ);
      setAim(s + 'Leg', lo, pick(lo, ft.clone().negate(), back), rootQ);
      const footUp = d(A, K);
      setAim(s + 'Foot', ft, footUp, rootQ); setAim(s + 'ToeBase', ft, footUp, rootQ);
      const ua = d(Sx || S, E, al, out), fa = d(E, W, al, out);
      const bend = fa.clone().addScaledVector(ua, -fa.dot(ua));
      const pit = bend.length() > .12 ? bend : (front ? v3(0, 0, 1) : chestFor(trunk));
      setAim(s + 'Arm', ua, pit, rootQ);
      setAim(s + 'ForeArm', fa, bend.length() > .12 ? bend : pit, rootQ);
      setAim(s + 'Hand', fa, bend.length() > .12 ? bend : pit, rootQ);
    }
    for (const f of FING) { f.quaternion.multiply(tmpQ2.setFromAxisAngle(FAX, FANG)); }
    model.updateMatrixWorld(true);
    // Colocar: la cadera del modelo (entre las dos piernas) en la cadera del monigote
    const hm = wp(b('LeftUpLeg')).add(wp(b('RightUpLeg'))).multiplyScalar(.5);
    root.position.set(P.H[0] - hm.x, -P.H[1] - hm.y, -hm.z);
    root.updateMatrixWorld(true);
  }

  // Material de gimnasio en 3D: mancuernas, kettlebells y barra olímpica
  const chrome = new THREE.MeshStandardMaterial({ color: 0xd9dde3, metalness: .95, roughness: .22 });
  const iron = new THREE.MeshStandardMaterial({ color: 0x2a2b2e, metalness: .55, roughness: .45 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x1e1f22, metalness: .05, roughness: .8 });
  const bump = new THREE.MeshStandardMaterial({ color: 0xb5533c, metalness: .05, roughness: .65 });
  const cyl = (r, l, m, seg = 28) => new THREE.Mesh(new THREE.CylinderGeometry(r, r, l, seg), m);
  const mkDumb = () => { const g = new THREE.Group(); g.add(cyl(1.5, 13, chrome));
    for (const s of [-1, 1]) { const h = cyl(5, 6.5, rubber, 6); h.position.y = s * 9.8; g.add(h); const c = cyl(2.2, 1.2, chrome); c.position.y = s * 6.2; g.add(c); }
    return g; };
  const mkKb = () => { const g = new THREE.Group();
    const bell = new THREE.Mesh(new THREE.SphereGeometry(7.5, 32, 24), iron); bell.scale.set(1, .92, 1); bell.position.y = -10; g.add(bell);
    const base = cyl(4.2, 1.5, iron); base.position.y = -16.6; g.add(base);
    const hd = new THREE.Mesh(new THREE.TorusGeometry(4.6, 1.15, 14, 32, Math.PI), iron); hd.rotation.z = 0; hd.position.y = -3.2; g.add(hd);
    for (const s of [-1, 1]) { const leg = cyl(1.15, 4, iron); leg.position.set(s * 4.6, -5, 0); g.add(leg); }
    return g; };
  const mkBar = () => { const g = new THREE.Group(); g.add(cyl(1.25, 150, chrome));
    for (const s of [-1, 1]) {
      const sl = cyl(2.4, 34, chrome); sl.position.y = s * 92; g.add(sl);
      const col = cyl(3.2, 2.5, chrome); col.position.y = s * 74; g.add(col);
      const p1 = cyl(17, 4.5, bump, 40); p1.position.y = s * 78; g.add(p1);
      const p2 = cyl(13.5, 3.2, rubber, 40); p2.position.y = s * 82.5; g.add(p2);
      const hub = cyl(4, 5.2, chrome); hub.position.y = s * 78; g.add(hub);
    }
    return g; };
  const EQ = { dR: mkDumb(), dL: mkDumb(), kR: mkKb(), kL: mkKb(), bar: mkBar() };
  for (const k in EQ) { EQ[k].visible = false; scene.add(EQ[k]); EQ[k].traverse(o => { if (o.isMesh) o.frustumCulled = false; }); }
  const Yax = new V(0, 1, 0);
  const grip = s => { const h = wp(b(s + 'Hand')), m = b(s + 'HandMiddle1') ? wp(b(s + 'HandMiddle1')) : h.clone(); return h.lerp(m, .75); };
  const axis = (o, dir) => o.quaternion.setFromUnitVectors(Yax, dir.clone().normalize());
  const mB = new THREE.Matrix4();
  function orientKb(o, dn, lat) { const y = dn.clone().negate().normalize(), x = lat.clone().addScaledVector(y, -lat.dot(y)); if (x.lengthSq() < 1e-4) x.set(0, 0, 1); x.normalize(); const z = new V().crossVectors(x, y); o.quaternion.setFromRotationMatrix(mB.makeBasis(x, y, z)); }
  function equipar(h, front) {
    for (const k in EQ) EQ[k].visible = false;
    if (!h) return;
    const rq = root.quaternion, lat = new V(1, 0, 0).applyQuaternion(rq), up = new V(0, 1, 0), backV = new V(0, 0, -1).applyQuaternion(rq);
    const near = front ? 'Left' : 'Right', far = front ? 'Right' : 'Left';
    const gR = grip(near), gL = grip(far);
    if (h === 'bb') { const c = gR.clone().add(gL).multiplyScalar(.5); EQ.bar.position.copy(c); axis(EQ.bar, lat); EQ.bar.visible = true; return; }
    if (h === 'dbc') { const c = gR.clone().add(gL).multiplyScalar(.5); EQ.dR.position.copy(c).addScaledVector(up, -4); axis(EQ.dR, up); EQ.dR.visible = true; return; }
    if (h === 'kbc') { const c = gR.clone().add(gL).multiplyScalar(.5); EQ.kR.position.copy(c).addScaledVector(up, 3); orientKb(EQ.kR, up.clone().negate(), lat); EQ.kR.visible = true; return; }
    const put = (s, kind, key) => {
      const g = grip(s), el = wp(b(s + 'ForeArm')), fa = g.clone().sub(el).normalize(), o = EQ[key];
      o.position.copy(g); o.visible = true;
      if (kind === 'd') { axis(o, lat); return; }
      // kettlebell: cuelga si el antebrazo va hacia abajo; si va hacia arriba, descansa detrás del antebrazo
      const dn = fa.y > .35 ? backV.clone().addScaledVector(fa, -backV.dot(fa)).normalize() : up.clone().negate();
      orientKb(o, dn, lat);
    };
    const kind = h[0] === 'd' ? 'd' : 'k', two = h.endsWith('2');
    put(near, kind, kind + 'R'); if (two) put(far, kind, kind + 'L');
  }

  // Aparatos del escenario en 3D (bancos, barras, poleas, cajones...): giran con la persona
  const PG = new THREE.Group(); scene.add(PG);
  const M = (c, me, ro) => new THREE.MeshStandardMaterial({ color: c, metalness: me, roughness: ro });
  const mSteel = M(0x3d4149, .6, .4), mPad = M(0x2b2e35, 0, .7), mBench = M(0x575c68, .15, .65), mWood = M(0xb88a5c, 0, .8),
    mCable = M(0x18191c, .2, .5), mStrap = M(0xe9a92e, 0, .6), mWall = M(0x8f877e, 0, .95), mRope = M(0x6a5a45, 0, .9);
  mWall.transparent = true; mWall.opacity = .45; mWall.depthWrite = false;
  const GB = new THREE.BoxGeometry(1, 1, 1), GC = new THREE.CylinderGeometry(1, 1, 1, 28);
  const pool = []; let pi = 0, PH = 0;
  const get = (geo, mat) => { let m = pool[pi]; if (!m) { m = new THREE.Mesh(geo, mat); m.frustumCulled = false; PG.add(m); pool.push(m); }
    m.geometry = geo; m.material = mat; m.visible = true; m.position.set(0, 0, 0); m.quaternion.identity(); m.scale.set(1, 1, 1); pi++; return m; };
  const L2 = (p, z = 0) => new V(p[0] - PH, -p[1], z);
  const boxAt = (cx, cy, w, h, d, mat, z = 0) => { const m = get(GB, mat); m.position.set(cx - PH, -cy, z); m.scale.set(w, h, d); };
  const seg = (a, c, t, d, mat, z = 0) => { const dx = c[0] - a[0], dy = c[1] - a[1], L = Math.hypot(dx, dy) || 1, m = get(GB, mat);
    m.position.set((a[0] + c[0]) / 2 - PH, -(a[1] + c[1]) / 2, z); m.rotation.set(0, 0, Math.atan2(-dy, dx)); m.scale.set(L + t * .5, t, d); };
  const rod = (A, B, r, mat) => { const d = B.clone().sub(A), L = d.length() || 1, m = get(GC, mat);
    m.position.copy(A).add(B).multiplyScalar(.5); m.quaternion.setFromUnitVectors(Yax, d.divideScalar(L)); m.scale.set(r, L, r); };
  const zbar = (p, len, r, mat, z = 0) => { const m = get(GC, mat); m.position.set(p[0] - PH, -p[1], z); m.rotation.set(Math.PI / 2, 0, 0); m.scale.set(r, len, r); };
  const xbar = (p, len, r, mat, z = 0) => { const m = get(GC, mat); m.position.set(p[0] - PH, -p[1], z); m.rotation.set(0, 0, Math.PI / 2); m.scale.set(r, len, r); };
  const CAJON = { step: 1, feetBox: 1, boxAhead: 1, sled: 1, benchHand: 0 };
  function escenario(env, front, P, rot) {
    pi = 0; for (const m of pool) m.visible = false;
    if (!env || !env.p || !env.p.length) return;
    PH = P.H[0]; PG.position.set(PH, 0, 0); PG.rotation.set(0, rot, 0); PG.updateMatrixWorld(true);
    const k = env.k, BAR = k === 'barTop' || k === 'barLow', DIP = k === 'bars', RACK = k === 'rack', WALL = k === 'wall' || k === 'wallF',
      TORRE = /^cable|^cross/.test(k);
    const near = front ? 'Left' : 'Right', far = front ? 'Right' : 'Left';
    const loc = w => PG.worldToLocal(w);
    const gz = s => loc(grip(s)).z;
    const pegar = p => {
      const opts = [[P.W, () => grip(near)], [P.W2, () => grip(far)], [P.A, () => wp(b(near + 'Foot'))], [P.A2, () => wp(b(far + 'Foot'))],
        [P.F, () => wp(b(near + 'ToeBase'))], [P.F2, () => wp(b(far + 'ToeBase'))], [P.K, () => wp(b(near + 'Leg'))], [P.K2, () => wp(b(far + 'Leg'))]];
      for (const [q, f] of opts) if (q && Math.hypot(q[0] - p[0], q[1] - p[1]) < 1.5) return loc(f());
      return L2(p);
    };
    for (const e of env.p) {
      const c = String(e.c || '').split(' ')[0];
      if (e.k === 'l') {
        const a = e.a, z = e.b;
        if (c === 'wallL') {
          if (WALL) { seg(a, z, 4, 90, mWall); continue; }
          const zs = BAR || RACK ? [-58, 58] : DIP ? [gz(near), gz(far)] : TORRE ? [0] : [-12, 12], t = TORRE ? 7 : 3.4;
          for (const zz of zs) seg(a, z, t, t, mSteel, zz);
        } else if (c === 'rest') seg(a, z, 7, 28, mPad);
        else if (c === 'rail') { if (k === 'smith') for (const zz of [-60, 60]) seg(a, z, 3, 3, chrome, zz); else seg(a, z, 4, 26, mSteel); }
        else if (c === 'plate') { if (k === 'pulldown') zbar([(a[0] + z[0]) / 2, (a[1] + z[1]) / 2], 90, 1.3, chrome); else seg(a, z, 3.5, 34, mSteel); }
        else if (c === 'cable' || c === 'strap' || c === 'rope') rod(pegar(a), pegar(z), c === 'cable' ? .55 : c === 'strap' ? 1.1 : 1.8, c === 'cable' ? mCable : c === 'strap' ? mStrap : mRope);
      } else if (e.k === 'b') {
        const caja = CAJON[k], blando = c === 'pad' || c === 'eq', lejos = / far/.test(e.c || '');
        if (lejos) { boxAt(e.x + e.w / 2, e.y + e.h / 2, e.w, e.h, 8, mPad, -22); continue; }   // respaldo: detrás de la persona
        boxAt(e.x + e.w / 2, e.y + e.h / 2, e.w, e.h, blando ? (c === 'pad' ? 26 : 16) : caja ? 44 : 30, blando ? mPad : caja ? mWood : mBench);
      } else if (e.k === 'c') {
        if (c === 'pin') {
          if (BAR) zbar(e.p, 124, 1.5, chrome);
          else if (DIP) for (const zz of [gz(near), gz(far)]) xbar(e.p, 56, 1.8, chrome, zz);
          else if (RACK) for (const zz of [-58, 58]) boxAt(e.p[0], e.p[1], 7, 3, 7, mSteel, zz);
          else zbar(e.p, 5, e.r, mSteel);
        } else if (c === 'pad') zbar(e.p, 26, e.r, mPad);
        else if (c === 'env') zbar(e.p, 5, e.r, mSteel);
      }
    }
  }

  let renderer = null, canvas = null, snapR = null;
  return {
    _fing(ax, ang) { FAX = ax; FANG = ang; },
    attach(cv) {
      if (canvas === cv) return;
      if (renderer) renderer.dispose();
      canvas = cv; renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
    },
    frame({ P, q, front, vb, rot = 0, mus, cBase, cMus, cJoint, h: eq = '', env = null }) {
      if (!renderer) return;
      const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return;
      const s = renderer.getSize(new THREE.Vector2()); if (s.x !== w || s.y !== h) renderer.setSize(w, h, false);
      const [x0, y0, vw, vh] = vb; camera.left = x0; camera.right = x0 + vw; camera.top = -y0; camera.bottom = -(y0 + vh); camera.updateProjectionMatrix();
      paint(mus, cBase, cMus, cJoint);
      pose(P, q, front, rot);
      equipar(eq, front); escenario(env, front, P, rot);
      renderer.render(scene, camera);
    },
    // Foto fija para las miniaturas (con un dibujador propio, sin tocar el lienzo de la vista grande)
    snap({ P, q, front, vb, mus, cBase, cMus, cJoint, h: eq = '', env = null }, w, h) {
      if (!snapR) { const cv = document.createElement('canvas'); snapR = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true }); snapR.outputColorSpace = THREE.SRGBColorSpace; snapR.setPixelRatio(1); }
      snapR.setSize(w, h, false);
      const [x0, y0, vw, vh] = vb; camera.left = x0; camera.right = x0 + vw; camera.top = -y0; camera.bottom = -(y0 + vh); camera.updateProjectionMatrix();
      paint(mus, cBase, cMus, cJoint); pose(P, q, front, 0); equipar(eq, front); escenario(env, front, P, 0);
      snapR.render(scene, camera);
      return snapR.domElement.toDataURL('image/png');
    },
  };
}
