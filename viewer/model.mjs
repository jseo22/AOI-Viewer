// Final AOI keys, names and default colors from the Painter.
const AOIS = [
      [
            "toe_design",
            "① 앞코 디자인 영역",
            [
                  0.9019607843137255,
                  0.09803921568627451,
                  0.29411764705882354
            ]
      ],
      [
            "front_mesh_panel",
            "② 앞쪽 메쉬 패널",
            [
                  0.2627450980392157,
                  0.38823529411764707,
                  0.8470588235294118
            ]
      ],
      [
            "left_logo",
            "③ 좌측 로고 영역",
            [
                  1.0,
                  0.8823529411764706,
                  0.09803921568627451
            ]
      ],
      [
            "right_stripe",
            "④ 우측 스트라이프 영역",
            [
                  0.6039215686274509,
                  0.38823529411764707,
                  0.1411764705882353
            ]
      ],
      [
            "side_lower_transparent_design",
            "⑤ 측면 밑 투명 디자인",
            [
                  0.23529411764705882,
                  0.7058823529411765,
                  0.29411764705882354
            ]
      ],
      [
            "collar_back_logo",
            "⑥ 신발 입구/뒤 표면 및 로고",
            [
                  0.25882352941176473,
                  0.8313725490196079,
                  0.9568627450980393
            ]
      ],
      [
            "instep_laces",
            "⑦ 발등 / 신발끈 영역",
            [
                  0.9607843137254902,
                  0.5098039215686274,
                  0.19215686274509805
            ]
      ],
      [
            "rear_sole",
            "⑧ 뒷 밑창",
            [
                  1,
                  0.35,
                  0.65
            ]
      ],
      [
            "front_sole",
            "⑨ 앞 밑창",
            [
                  0.5019607843137255,
                  0.5019607843137255,
                  0.5019607843137255
            ]
      ]
];
const geometryKeys = ['x','y','z','scale_0','scale_1','scale_2','rot_0','rot_1','rot_2','rot_3','opacity'];
const colorKeys = ['f_dc_0','f_dc_1','f_dc_2'];
const layout = 'shoe-final-9-v1';

export function readHeader(buffer) {
  const prefix = new TextDecoder().decode(new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 65536)));
  if (prefix.startsWith('version https://git-lfs.github.com/spec/v1')) {
    throw new Error('Git LFS 포인터가 반환되었습니다. 서버에 실제 PLY 파일을 배포해야 합니다.');
  }
  const header = prefix.match(/^ply\r?\n[\s\S]*?^end_header\r?\n/m)?.[0];
  if (!header || !/^format binary_little_endian 1\.0\r?$/m.test(header)) {
    throw new Error('binary_little_endian Gaussian PLY 헤더가 필요합니다.');
  }
  const elements = [...header.matchAll(/^element (\S+) (\d+)\r?$/gm)];
  const count = Number(elements[0]?.[2]);
  if (elements.length !== 1 || elements[0][1] !== 'vertex' || !count || count > 2e6) {
    throw new Error('지원 범위를 벗어난 PLY 요소 또는 점 개수입니다.');
  }
  const sizes = {float:4,float32:4,uchar:1,uint8:1,char:1,int8:1,short:2,ushort:2,int:4,uint:4,double:8};
  const fields = new Map();
  let stride = 0;
  for (const declaration of header.matchAll(/^property\s+([^\r\n]+)$/gm)) {
    const [type, name, extra] = declaration[1].trim().split(/\s+/);
    if (extra || !name || !Object.hasOwn(sizes, type) || fields.has(name)) throw new Error('지원하지 않는 PLY 속성입니다.');
    fields.set(name, {type, offset:stride});
    stride += sizes[type];
  }
  for (const key of [...geometryKeys, ...colorKeys]) {
    if (!['float','float32'].includes(fields.get(key)?.type)) throw new Error('필수 PLY 속성 누락: ' + key);
  }
  const label = fields.get('aoi_id');
  if (label && !['uchar','uint8'].includes(label.type)) throw new Error('aoi_id는 uchar여야 합니다.');
  const offset = new TextEncoder().encode(header).length;
  if (buffer.byteLength !== offset + count * stride) throw new Error('PLY 데이터 길이가 헤더와 다릅니다.');
  const embedded = header.match(/^comment gaussian_aoi_palette_v1 (.+)$/m);
  const revision = header.match(/^comment gaussian_aoi_layout_v1 (.+)$/m)?.[1].trim();
  if (revision && revision !== layout) throw new Error('최종 9개 AOI 형식으로 내보낸 PLY가 필요합니다.');
  return { count, fields, stride, offset, label, embedded, revision, view:new DataView(buffer,offset), buffer };
}

function palette(entries) {
  if (!Array.isArray(entries) || entries.length !== 9) throw new Error('최종 AOI 팔레트는 9개여야 합니다.');
  const result = [];
  for (const entry of entries) {
    if (!entry || !Number.isInteger(entry.id) || entry.id < 1 || entry.id > 9 || result[entry.id-1]
        || entry.key !== AOIS[entry.id-1][0] || !Array.isArray(entry.color) || entry.color.length !== 3
        || entry.color.some(value => !Number.isFinite(value) || value < 0 || value > 1)) {
      throw new Error('최종 AOI ID·키 또는 색상이 올바르지 않습니다.');
    }
    result[entry.id-1] = { ...entry, name: typeof entry.name === 'string' && entry.name.trim() ? entry.name : AOIS[entry.id-1][1] };
  }
  return result;
}

async function sha256(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2,'0')).join('');
}

export async function verifySidecar(ply, data) {
  if (data?.schema !== 'gaussian-aoi-v1' || data.vertexCount !== ply.count) throw new Error('AOI JSON 형식 또는 점 개수가 일치하지 않습니다.');
  if (data.sha256 && data.sha256 === await sha256(ply.buffer)) return;
  if (data.geometrySha256) {
    const bytes = new Uint8Array(ply.buffer, ply.offset);
    const geometry = new Uint8Array(ply.count * geometryKeys.length * 4);
    const offsets = geometryKeys.map(key => ply.fields.get(key).offset);
    let write = 0;
    for (let i = 0; i < ply.count; i++) {
      for (const offset of offsets) {
        const start = i * ply.stride + offset;
        for (let j = 0; j < 4; j++) geometry[write++] = bytes[start+j];
      }
    }
    if (data.geometrySha256 === await sha256(geometry)) return;
  }
  throw new Error('AOI JSON과 PLY의 지문이 일치하지 않습니다.');
}

export async function readAnnotations(ply, loadSidecar) {
  const data = ply.embedded && ply.label ? null : await loadSidecar();
  if (data !== null) await verifySidecar(ply, data);
  if (!ply.label && !data) throw new Error('PLY에 aoi_id가 없습니다. 일치하는 최종 AOI JSON이 필요합니다.');
  if (!ply.embedded && !data && !ply.revision) throw new Error('AOI 팔레트 또는 최종 레이아웃 정보가 필요합니다.');
  const entries = palette(ply.embedded ? JSON.parse(ply.embedded[1]) : data?.aois ??
    AOIS.map(([key,name,color],i) => ({id:i+1,key,name,color})));
  const source = data?.labels;
  if (!ply.label && (!Array.isArray(source) || source.length !== ply.count)) throw new Error('AOI JSON 라벨 개수가 일치하지 않습니다.');
  const labels = new Uint8Array(ply.count);
  for (let i = 0; i < ply.count; i++) {
    const value = ply.label ? ply.view.getUint8(i * ply.stride + ply.label.offset) : source[i];
    if (!Number.isInteger(value) || value < 0 || value > 9) throw new Error('AOI ID 범위 오류');
    labels[i] = value;
  }
  return {entries, labels};
}

export async function downloadModel(url, progress) {
  const response = await fetch(url);
  if (!response.ok) throw new Error('모델 요청 실패 (HTTP ' + response.status + ')');
  const total = Number(response.headers.get('Content-Length'));
  if (!response.body) return response.arrayBuffer();
  const reader = response.body.getReader();
  const chunks = [];
  let loaded = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.length;
    progress(loaded, total >= loaded ? total : 0);
  }
  if (chunks.length === 1 && chunks[0].byteOffset === 0 && chunks[0].buffer.byteLength === loaded) return chunks[0].buffer;
  const bytes = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes.buffer;
}

