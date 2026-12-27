/*
  Acid Vending — the statue file
  ---------------------------------------------------------------------------
  assets/model/smk17-kas2036-david.txt says where it comes from. Gzipped:

    u32       length of the header
    header    JSON: counts, bounding box, distance field size
    planes    each attribute split into byte planes and stored as differences,
              which is what makes it compress: position (u16 x3), octahedral
              normal (i16 x2), index (u32, zigzag), finish, shade and hollow
              (u8 each), distance field (u8)
*/

export async function loadStatue(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());

  const headerLength = new DataView(bytes.buffer).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + headerLength)));
  const { vertices, indices, field } = header;
  let at = 4 + headerLength;

  const planes = (count, size) => {
    const out = new Uint32Array(count);
    for (let byte = 0; byte < size; byte++) {
      for (let i = 0; i < count; i++) out[i] |= bytes[at++] << (8 * byte);
    }
    return out;
  };
  /* Undo the differences for one channel of an interleaved array. */
  const sum = (source, start, count, target, stride, offset, mask) => {
    for (let i = 0, value = 0; i < count; i++) {
      value = (value + source[start + i]) & mask;
      target[i * stride + offset] = value;
    }
  };

  const position = new Uint16Array(vertices * 4), normal = new Int16Array(vertices * 2);
  const index = new Uint32Array(indices), look = new Uint8Array(vertices * 4);

  const rawPosition = planes(vertices * 3, 2), rawNormal = planes(vertices * 2, 2), rawIndex = planes(indices, 4);
  for (let axis = 0; axis < 3; axis++) sum(rawPosition, axis * vertices, vertices, position, 4, axis, 0xffff);
  for (let axis = 0; axis < 2; axis++) sum(rawNormal, axis * vertices, vertices, normal, 2, axis, 0xffff);
  for (let i = 0, value = 0; i < indices; i++) index[i] = value += (rawIndex[i] >>> 1) ^ -(rawIndex[i] & 1);
  for (let channel = 0; channel < 3; channel++, at += vertices) sum(bytes, at, vertices, look, 4, channel, 0xff);

  const distance = bytes.slice(at), row = field.size[0];
  for (let i = 0; i < distance.length; i++) if (i % row) distance[i] += distance[i - 1];

  return { ...header, position, normal, index, look, distance };
}
