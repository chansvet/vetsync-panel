const fs = require('fs');
const vm = require('vm');
const html = fs.readFileSync('../vet_calculator/index.html', 'utf8');
const start = html.indexOf('const DEFAULT_DRUGS = [');
const end = html.indexOf('\n];', start);
if (start < 0 || end < 0) throw new Error('Calculator defaults not found');
const records = vm.runInNewContext(html.slice(start, end + 3) + '\nDEFAULT_DRUGS');
const exported = records.filter((drug) => !drug.combo && !drug.tab);
for (const drug of [
  { name: 'Cefotaxime', dose: null, conc: 200, sc: false, note: '' },
  { name: 'Amikacin', dose: null, conc: 125, sc: false, note: '' },
  // 2027-01-01 사용자가 알려준 병원 제품 역가. 기본 용량은 정하지 않았으므로 차트에 적힌 용량으로만 계산한다.
  { name: 'Esomeprazole', dose: null, conc: 10, sc: false, note: '' },
  { name: 'Dexamethasone', dose: null, conc: 5, sc: false, note: '' },
  { name: 'Phenobarbital', dose: null, conc: 100, sc: false, note: '' },
  { name: 'Fuzapladib', dose: null, conc: 4, sc: false, note: '' },
  { name: 'DPO', dose: null, conc: 0.04, unit: 'ug', concentrationLabel: '40 µg/mL', sc: true, note: '' },
  { name: 'Iron dextran', dose: null, conc: 100, sc: false, note: '프로롱갈' },
  { name: 'Butorphanol', dose: null, conc: 1, sc: false, note: '' },
  { name: 'PDS', dose: null, conc: 10, sc: true, note: '' },
  { name: 'Clindamycin', dose: null, conc: 150, sc: false, note: '훌그램 300mg/2mL' },
]) {
  const index = exported.findIndex((record) => record.name === drug.name);
  if (index >= 0) exported[index] = { ...exported[index], conc: drug.conc };
  else exported.push(drug);
}
const sharedComboNames = new Set(['Chlorpheniramine']);
records.filter((drug) => drug.combo).flatMap((drug) => drug.items || []).forEach((item) => {
  if (sharedComboNames.has(item.name) && !exported.some((drug) => drug.name === item.name)) exported.push(item);
});
fs.writeFileSync('drug-defaults.json', JSON.stringify(exported, null, 2) + '\n');
