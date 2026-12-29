/** Arkride's WebM subset: one silent VP8 track, millisecond timestamps, one keyframe per cluster. */
export interface VideoFrameData {
  time: number;
  data: Uint8Array;
}

// EBML v1, DocType webm, followed by the Segment ID. All variable sizes use four-byte EBML VINTs.
const header = Uint8Array.of(
  0x1a,
  0x45,
  0xdf,
  0xa3,
  0x9f,
  0x42,
  0x86,
  0x81,
  1,
  0x42,
  0xf7,
  0x81,
  1,
  0x42,
  0xf2,
  0x81,
  4,
  0x42,
  0xf3,
  0x81,
  8,
  0x42,
  0x82,
  0x84,
  119,
  101,
  98,
  109,
  0x42,
  0x87,
  0x81,
  2,
  0x42,
  0x85,
  0x81,
  2,
  0x18,
  0x53,
  0x80,
  0x67,
);
const info = Uint8Array.of(0x15, 0x49, 0xa9, 0x66, 0xa6, 0x2a, 0xd7, 0xb1, 0x83, 0x0f, 0x42, 0x40, 0x44, 0x89, 0x88);
const app = new TextEncoder().encode('Arkride');
const track = Uint8Array.of(
  0x4d,
  0x80,
  0x87,
  ...app,
  0x57,
  0x41,
  0x87,
  ...app,
  0x16,
  0x54,
  0xae,
  0x6b,
  0x9d,
  0xae,
  0x9b,
  0xd7,
  0x81,
  1,
  0x73,
  0xc5,
  0x81,
  1,
  0x83,
  0x81,
  1,
  0x86,
  0x85,
  86,
  95,
  86,
  80,
  56,
  0xe0,
  0x88,
  0xb0,
  0x82,
);
const segmentStart = header.length + 4;
const durationOffset = segmentStart + info.length;
const trackOffset = durationOffset + 8;
const widthOffset = trackOffset + track.length;
const firstCluster = widthOffset + 6;
const clusterBytes = 21;
const vint = 0x10000000;

/** Lossy WebP carries a complete VP8 keyframe. Reuse it without decoding or re-encoding pixels. */
export function webpKeyframe(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 12 || view.getUint32(0) !== 0x52494646 || view.getUint32(8) !== 0x57454250) return; // RIFF, WEBP
  for (let offset = 12; offset + 8 <= bytes.length;) {
    const size = view.getUint32(offset + 4, true);
    const end = offset + 8 + size;
    if (end > bytes.length) return;
    if (view.getUint32(offset) === 0x56503820) return bytes.subarray(offset + 8, end); // VP8
    offset = end + (size % 2);
  }
}

export function decodeWebpKeyframe(data: string) {
  const raw = atob(data);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = raw.charCodeAt(i);
  return webpKeyframe(bytes);
}

export function vp8Size(data: Uint8Array) {
  if (data.length <= 10 || (data[0]! & 0x11) !== 0x10 || data[3] !== 0x9d || data[4] !== 1 || data[5] !== 0x2a) return;
  const width = data[6]! | ((data[7]! & 63) << 8);
  const height = data[8]! | ((data[9]! & 63) << 8);
  if (width && height) return { width, height };
}

export function muxWebm(frames: VideoFrameData[], duration: number) {
  const size = frames.length && vp8Size(frames[0]!.data);
  if (!size) throw new Error('No video frames were captured.');
  const length = frames.reduce((n, frame) => n + clusterBytes + frame.data.length, firstCluster);
  const bytes = new Uint8Array(length);
  const view = new DataView(bytes.buffer);
  bytes.set(header);
  view.setUint32(header.length, vint + length - segmentStart);
  bytes.set(info, segmentStart);
  view.setFloat64(durationOffset, duration);
  bytes.set(track, trackOffset);
  view.setUint16(widthOffset, size.width);
  view.setUint16(widthOffset + 2, 0xba82);
  view.setUint16(widthOffset + 4, size.height);
  let offset = firstCluster;
  for (const { time, data } of frames) {
    view.setUint32(offset, 0x1f43b675); // Cluster
    view.setUint32(offset + 4, vint + data.length + 13);
    view.setUint16(offset + 8, 0xe782); // Timestamp
    view.setUint16(offset + 10, time);
    bytes[offset + 12] = 0xa3; // SimpleBlock
    view.setUint32(offset + 13, vint + data.length + 4);
    view.setUint32(offset + 17, 0x81000080); // Track 1, relative time 0, keyframe
    bytes.set(data, offset + clusterBytes);
    offset += clusterBytes + data.length;
  }
  return bytes;
}

/** Accept only the layout we write, not arbitrary Matroska attachments or additional tracks. */
export function validWebm(bytes: Uint8Array) {
  if (bytes.length <= firstCluster) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const matches = (part: Uint8Array, offset: number) => part.every((byte, i) => bytes[offset + i] === byte);
  if (!matches(header, 0) || !matches(info, segmentStart) || !matches(track, trackOffset)) return false;
  if (view.getUint32(header.length) !== vint + bytes.length - segmentStart || view.getUint16(widthOffset + 2) !== 0xba82) return false;
  const duration = view.getFloat64(durationOffset);
  if (!(duration > 0 && duration <= 60000)) return false;
  let last = -1;
  for (let offset = firstCluster; offset < bytes.length;) {
    if (offset + clusterBytes > bytes.length || view.getUint32(offset) !== 0x1f43b675 || view.getUint16(offset + 8) !== 0xe782) return false;
    const time = view.getUint16(offset + 10);
    if (time <= last || time >= duration || bytes[offset + 12] !== 0xa3 || view.getUint32(offset + 17) !== 0x81000080) return false;
    const length = view.getUint32(offset + 4) - vint - 13;
    const end = offset + clusterBytes + length;
    if (length <= 10 || end > bytes.length || view.getUint32(offset + 13) !== vint + length + 4) return false;
    const size = vp8Size(bytes.subarray(offset + clusterBytes, end));
    if (size?.width !== view.getUint16(widthOffset) || size.height !== view.getUint16(widthOffset + 4)) return false;
    last = time;
    offset = end;
  }
  return true;
}
