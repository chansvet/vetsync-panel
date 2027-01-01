// 실제 처치표에서 나온 표기로 주사·채혈 분류를 확인한다. (2026-11 점검)
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');

let source = fs.readFileSync('vetsync-panel.src.js', 'utf8');
const tail = /\n  if \(!location\.hostname\.endsWith\('vetsync4\.vetu1\.com'\)\) \{[\s\S]*?\n  \}\n\}\)\(\);\s*$/;
assert.match(source, tail, '실행부를 찾지 못했다');
source = source.replace(tail, '\n  globalThis.__r = { isInjection, isLabAtDraw, labNameOf, noteOf, parseDrug, ELECTROLYTE };\n})();\n');
const context = { location: { href: 'https://vetsync4.vetu1.com/', hostname: 'vetsync4.vetu1.com' } };
vm.createContext(context);
vm.runInContext(source, context);
const { isInjection, isLabAtDraw, labNameOf, noteOf, parseDrug, ELECTROLYTE } = context.__r;
const lab = (name) => isLabAtDraw({ displayName: name, cells: [{ hourSlot: 9, status: 'PLANNED' }] });

// 주사로 잡아야 하는 것
['SAM 22', 'sam22', 'famo0.5', 'Meto', 'Leve 20', 'Cefotaxime 40', 'amikacin 10->15mpk',
  'Calcium gluconate 10% 1mg/kg iv for 30min', '브렌다 0.5ml iv', '브렌다 0.5ml', 'fuzapladib 0.4mpk iv', 'tranexamic acid 10mpk 2min', 'Pheno 2mpk 천천히']
  .forEach((n) => assert.ok(isInjection(n), '주사여야 함: ' + n));

// 주사에서 빼야 하는 것
['mida 0.2mpk iv PRN', 'mida 1ml iv PRN', 'Midazolam 1mpk',
  '포도당 20% 1ml/kg iv', '20%포도당 5ml iv', '20% 포도당 1ml slow iv', '20%Dex 1ml slow iv',
  'tranexamic acid 10ml/h 3시간', 'Tranexamic acid 10mg/kg/kr for 3hours',
  'Furosemide 1mg/kg/hr CRI', 'HSS 3ml/kg slow IV', 'HHS 7.5% 3ml/kg IV', 'NaHCO3 2cc/kg(주사용수 3배희석) for 1hr', 'NaHCO3 2cc/kg iv for 1hr', 'metro 15', 'R 인슐린 1U im', '캐닌슐린 15칸 SC', '항생제 PO', '심장약']
  .forEach((n) => assert.ok(!isInjection(n), '주사가 아님: ' + n));

// 채혈
['혈검 (CRP)', 'crp', '신4 가스 CRP', 'BUN CREA PHOS 가스', '채혈: cbc, crp, t.bil', '혈검 CBC CRP/지혈오래', '간이혈당', '케톤', '혈검(가스, 케톤)']
  .forEach((n) => assert.ok(lab(n), '채혈이어야 함: ' + n));
['바로박체크 (ml, 양상)', '흉부방사선']
  .forEach((n) => assert.ok(!lab(n), '채혈 목록이 아님: ' + n));

// 채혈 지시가 붙어도 검사명이 사라지면 안 된다 (2026-12-03 맥스)
const maxRow = { displayName: '혈검 (CRP, CBC) - 지혈 오래하기', instructionText: null };
assert.strictEqual(labNameOf(maxRow), '혈검 (CRP, CBC)');
assert.match(noteOf(maxRow), /지혈/);
assert.strictEqual(labNameOf({ displayName: '혈검 CBC CRP/지혈오래' }), '혈검 CBC CRP');
assert.strictEqual(labNameOf({ displayName: 'CBC 팔 채혈, 지혈 오래' }), 'CBC 팔 채혈, 지혈 오래');

// 2026-12-11 ~ 2027-01-02 점검에서 나온 표기
['처치전 buto 0.2 mpk', 'buto 0.1mpk IV prn', 'Esome 1', 'Fuzafladib 0.4mpk', 'fuzapladip 0.61ml',
  'chlropheniramine 0.2', 'NaHCO3 2.5ml slowly', 'Chlorpheniramine 0.2']
  .forEach((n) => assert.ok(isInjection(n), '주사여야 함: ' + n));
['dextrose 20% 6ml slow iv', 'dextrose 20% 6ml slow iv (PRN)', '20% glucose', 'Metro 15', '도부타민', '볼루벤 50ml',
  'tranexamic 10 속도:6/ total 18']
  .forEach((n) => assert.ok(!isInjection(n), '주사가 아님: ' + n));

// 표기가 흔들려도 같은 mL 가 나와야 한다 (5 kg)
const engine = require('./dose-engine')(require('./drug-defaults.json'));
const volume = (name) => { const d = parseDrug(name); return engine.calculate(d.drug, d.dose, '5 kg').text; };
[['maropitant 1mg/k iv', '0.50 mL'], ['maropitant 1mpk iv sid pm', '0.50 mL'], ['marpitant 1mpk iv sid(pm)', '0.50 mL'],
  ['ondansetron 1mpk IV slowly 20min', '2.50 mL'], ['tranexamic 10', '0.50 mL'], ['omeprazol 1mpk', '0.50 mL'],
  ['cefotaxim 40mpk iv', '1.00 mL'], ['chlropheniramine 0.2', '0.50 mL'], ['SRR 40이상시 furo 1', '0.50 mL'],
  ['calcium gluconate 10% 0.5ml/kg slow iv (30min)', '2.50 mL']]
  .forEach(([name, expected]) => assert.strictEqual(volume(name), expected, name));
assert.strictEqual(parseDrug('처치전 buto 0.2 mpk').drug, 'buto');
assert.match(parseDrug('처치전 buto 0.2 mpk').note, /처치전/);
assert.match(parseDrug('SRR 40이상시 furo 1').note, /SRR 40이상시/);
assert.strictEqual(parseDrug('Dexamethasone 0.15mg/kg/day iv').drug, 'Dexamethasone');

// 2027-01-01 등록한 병원 제품 역가 (5 kg)
[['Esome 1', '0.50 mL'], ['esomeprazole 1mpk iv', '0.50 mL'], ['dexa 0.15', '0.15 mL'], ['Dexamethasone 0.15mg/kg/day iv', '0.15 mL'],
  ['Pheno 4', '0.20 mL'], ['phenobarbital 3mpk iv', '0.15 mL'], ['Fuzapladib 0.4mpk 1분 iv (1회차)', '0.50 mL'], ['Fuzafladib 0.4mpk', '0.50 mL'],
  ['DPO 1ug/kg SC', '0.13 mL'], ['DPO 0.8mcg/kg SC', '0.10 mL'], ['DPO 1microgram/kg SC', '0.13 mL'],
  ['Iron dextran 10mpk IM', '0.50 mL'], ['Iron dextran 50mg/cat IM', '0.50 mL'], ['프로롱갈 10mpk IM', '0.50 mL'],
  ['butor 0.2', '1.00 mL'], ['buto 0.1mpk IV prn', '0.50 mL'], ['처치전 buto 0.2 mpk', '1.00 mL'], ['pds 0.5 SC', '0.25 mL'],
  ['Dalteparin 150ug/kg sc', '0.30 mL'], ['dalteparin 150mcg/kg sc', '0.30 mL'], ['dalte 150IU/kg sc tid', '0.30 mL'],
  ['Clindamycin 10mpk iv slowly BID', '0.33 mL'], ['훌그램 10mpk iv', '0.33 mL'],
  ['cepha 22', '0.55 mL'], ['Hydroxocobalamin 300ug/cat SC', '0.12 mL']]
  .forEach(([name, expected]) => assert.strictEqual(volume(name), expected, name));
// 기본 용량이 없는 약은 용량이 안 적혀 있으면 계산하지 않는다
assert.match(volume('dalteparin 150mpk sc'), /단위 확인/);
['esome iv', 'dexa iv', 'butor', 'DPO sc'].forEach((n) => assert.strictEqual(volume(n), '용량 확인 필요', n));
['pds 0.5', '코발라민 0.2ml', '훌그램 10mpk'].forEach((n) => assert.ok(isInjection(n), '주사여야 함: ' + n));
['atropine 0.02mpk iv', '아트로핀 0.02mpk sc', 'pds 0.5 PO', 'PDS 1T'].forEach((n) => assert.ok(!isInjection(n), '주사가 아님: ' + n));

// 2027-01-01 채혈 점검
['라인 + 혈검(CBC, 가전, 12종, CRP) + 수액연결', '혈검 (CRP) 후 산소방', 'NH3', '응고계', 'D-dimer', '항체가검사 (sst tube 4개 받아주세요), crp']
  .forEach((n) => assert.ok(lab(n), '채혈이어야 함: ' + n));
['혈당 (Libre)', 'BG(리브레)', '혈당(리브레, 초록폰)', '리브레', '혈당', 'BG', '간이 혈당', '혈당/250이상시 R0.5칸']
  .forEach((n) => assert.ok(lab(n), '혈당도 넣어야 함: ' + n));
['BG<70 시 20% dextrose 2ml iv', '혈당 90이하시 5DS / 90이상시 HS', '요배양 확인', '채혈부위 아이스팩', 'Lactulose 2ml', '20% glucose', '복부초음파']
  .forEach((n) => assert.ok(!lab(n), '채혈 목록이 아님: ' + n));
assert.ok(ELECTROLYTE.test('라인 + 혈검(CBC, 가전, 12종, CRP) + 수액연결'));
assert.strictEqual(labNameOf({ displayName: '혈검 : saa, 경정맥 lac, glu / 양쪽 후지 glu, lac' }), '혈검 : saa, 경정맥 lac, glu / 양쪽 후지 glu, lac');
assert.strictEqual(labNameOf({ displayName: '혈검(CBC, TP/ALB, 혈액도말) - 지혈오래' }), '혈검(CBC, TP/ALB, 혈액도말)');
assert.strictEqual(noteOf({ displayName: '혈검: cbc,Tbil - 지혈 오래**' }), '지혈 오래**');
assert.strictEqual(noteOf({ displayName: '혈검 (CBC)', cells: [{ hourSlot: 9, cautionText: '왼쪽 앞다리 금지' }] }), '왼쪽 앞다리 금지');

console.log('recognition ok');
