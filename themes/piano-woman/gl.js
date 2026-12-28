/* Piano Woman — small WebGL2 helpers */

export function makeProgram(gl, vertex, fragment, attributes = ['aPosition', 'aNormal']) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, `#version 300 es\nprecision highp float;\nprecision highp sampler2D;\n${source}`);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  attributes.forEach((name, i) => gl.bindAttribLocation(program, i, name));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const logs = gl.getAttachedShaders(program).map((shader) => gl.getShaderInfoLog(shader));
    throw new Error([gl.getProgramInfoLog(program), ...logs].join('\n'));
  }
  const cache = {};
  return { program, at: (name) => (cache[name] ??= gl.getUniformLocation(program, name)) };
}

/*
  meshes.json says where each mesh starts in meshes.bin: positions (three uint16,
  0..1 between lo and hi), indices (uint16), then normals (three int8), if any.
  parts: where each part starts among the indices, and where the last one ends.
*/
export function makeMesh(gl, buffer, { lo, hi, at, vertices, indices, normals, parts }) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const attribute = (slot, data, type) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(slot);
    gl.vertexAttribPointer(slot, 3, type, true, 0, 0);
  };
  attribute(0, new Uint16Array(buffer, at, vertices * 3), gl.UNSIGNED_SHORT);
  const order = at + vertices * 6;
  if (normals) attribute(1, new Int8Array(buffer, order + indices * 2, vertices * 3), gl.BYTE);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(buffer, order, indices), gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  return { vao, lo, span: hi.map((v, i) => v - lo[i]), indices, parts };
}

/* Needs a program with uLo and uSpan. part: one of the mesh's parts; without it, all of it. */
export function drawMesh(gl, at, mesh, part) {
  const [from, to] = part === undefined ? [0, mesh.indices] : mesh.parts.slice(part, part + 2);
  gl.bindVertexArray(mesh.vao);
  gl.uniform3fv(at('uLo'), mesh.lo);
  gl.uniform3fv(at('uSpan'), mesh.span);
  gl.drawElements(gl.TRIANGLES, to - from, gl.UNSIGNED_SHORT, from * 2);
}

/* The pictures are light the shaders do sums with: no colour management. */
export function makeTexture(gl, unit, source, { flip = false } = {}) {
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flip);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
}

/* A depth buffer that can be read as a texture. Leaves its framebuffer bound. */
export function makeDepth(gl, width, height) {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, width, height);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const framebuffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, texture, 0);
  gl.drawBuffers([gl.NONE]);
  return { texture, framebuffer, width, height };
}
