/*
  Piano Woman — the camera
  ---------------------------------------------------------------------------
  Metres, with x to the right, y down the car and z up. The page shows the
  1920×1200 picture the camera would take, scaled to cover the window.
*/

export const IMAGE = [1920, 1200];
export const EYE = [-0.30, -1.15, 1.56];
export const LENS = [0.545, 0.3528, 0.63889];   /* vanishing point x, y and focal length, as shares of the picture */

const CROP = 0.2;          /* of the height that does not fit, the share cut from the top */
const PORTRAIT_AIM = 0.585; /* upright screens look at the display, with the round window under it */
const YAW = 3 * Math.PI / 180;
const TILT = 1.5 * Math.PI / 180;
const LEAN = [0.065, 0.025];
const EASE = 0.06;         /* share of the way per frame */

export const CAMERA_GLSL = `
uniform vec3 uEye;
uniform mat3 uCam;
uniform vec2 uRes;
uniform float uAim;
const vec3 LENS = vec3(${LENS.join()});
const vec2 IMAGE = vec2(${IMAGE.map((n) => n.toFixed(1)).join()});
const float CROP = ${CROP};
/* z / w falls with 1 / distance, near plane at 0.3 m */
vec4 toPage(vec3 world) {
  vec3 q = (world - uEye) * uCam;
  vec2 uv = vec2(LENS.x + LENS.z * q.x / q.y, LENS.y - 1.6 * LENS.z * q.z / q.y);
  float k = max(uRes.x / IMAGE.x, uRes.y / IMAGE.y);
  uv.y -= (1. - uRes.y / (IMAGE.y * k)) * CROP;
  vec2 page = vec2((uv.x - uAim) * IMAGE.x * k / uRes.x * 2., 1. - 2. * uv.y * IMAGE.y * k / uRes.y);
  return vec4(page * q.y, q.y - .6, q.y);
}
float distanceTo(vec3 world) { return ((world - uEye) * uCam).y; }
/* the direction a pixel looks in; y is 1 before the head turns */
vec3 lookThrough(vec2 pixel) {
  float k = max(uRes.x / IMAGE.x, uRes.y / IMAGE.y);
  vec2 uv = vec2((pixel.x - .5 * uRes.x) / (IMAGE.x * k) + uAim, (uRes.y - pixel.y) / (IMAGE.y * k));
  uv.y += (1. - uRes.y / (IMAGE.y * k)) * CROP;
  return uCam * vec3((uv.x - LENS.x) / LENS.z, 1., (uv.y - LENS.y) / (-1.6 * LENS.z));
}`;

/* A head that turns toward the pointer, and the eyes that move with it. */
export function makeCamera() {
  const camera = { eye: [...EYE], turn: [1, 0, 0, 0, 1, 0, 0, 0, 1], aim: 0.5, scale: 1, width: 1, height: 1 };
  const to = [0, 0];
  const at = [0, 0];

  addEventListener('pointermove', (event) => {
    if (event.pointerType === 'touch') return;
    to[0] = event.clientX / innerWidth * 2 - 1;
    to[1] = 1 - event.clientY / innerHeight * 2;
  }, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => { to.fill(0); });

  camera.resize = (width, height) => {
    camera.width = width;
    camera.height = height;
    camera.scale = Math.max(width / IMAGE[0], height / IMAGE[1]);
    camera.aim = width < height ? PORTRAIT_AIM : 0.5;
  };

  camera.follow = (still) => {
    for (let i = 0; i < 2; i++) at[i] = still ? 0 : at[i] + (to[i] - at[i]) * EASE;
    const [a, b] = [Math.cos(YAW * at[0]), Math.sin(YAW * at[0])];
    const [c, d] = [Math.cos(TILT * at[1]), Math.sin(TILT * at[1])];
    camera.turn = [a, -b, 0, b * c, a * c, d, -b * d, -a * d, c];
    camera.eye = [EYE[0] + LEAN[0] * at[0], EYE[1], EYE[2] + LEAN[1] * at[1]];
  };

  /* How far the eyes have moved from where the light was rendered. */
  camera.strayed = () => Math.hypot(camera.eye[0] - EYE[0], camera.eye[2] - EYE[2]);

  /* Device pixels per metre, one metre away. */
  camera.pixelsPerMetre = () => LENS[2] * IMAGE[0] * camera.scale;

  /* A point of the scene in device pixels; the same sums as toPage(). */
  camera.project = (point) => {
    const p = point.map((v, i) => v - camera.eye[i]);
    const [x, y, z] = [0, 3, 6].map((i) => camera.turn[i] * p[0] + camera.turn[i + 1] * p[1] + camera.turn[i + 2] * p[2]);
    const tall = IMAGE[1] * camera.scale;
    return [
      (LENS[0] + LENS[2] * x / y - camera.aim) * IMAGE[0] * camera.scale + camera.width / 2,
      (LENS[1] - 1.6 * LENS[2] * z / y) * tall - (tall - camera.height) * CROP
    ];
  };

  camera.send = (gl, at) => {
    gl.uniform3fv(at('uEye'), camera.eye);
    gl.uniformMatrix3fv(at('uCam'), false, camera.turn);
    gl.uniform2f(at('uRes'), camera.width, camera.height);
    gl.uniform1f(at('uAim'), camera.aim);
  };

  return camera;
}
