// Data is exported from vet_calculator's DEFAULT_DRUGS by sync-drug-data.js.
const createDoseEngine = (drugs) => {
  const normalize = (s) => String(s || '').toLowerCase().replace(/[\s._-]+/g, '');
  const aliases = [
    ['SAM', '유니설암', '설밤'], ['Famotidine', 'famo', '파모', '모틴'],
    ['Maropitant', 'maro', 'marpitant', 'cerenia', '세레니아'], ['Enrofloxacin', 'enro', '바이트릴'],
    ['Vitamin K', 'vit k', 'vit k1', 'vitamin k1', 'vit k am', '비타민k'], ['Metoclopramide', 'meto', '메토클로프라미드', '메토클로프라마이드', '메토'],
    ['Cefazolin', 'cefa', 'cepha', '세파졸린'], ['Ondansetron', 'ondan', '온단세트론'],
    ['Omeprazole', 'omeprazol', '오메프라졸'], ['Carprofen'],
    ['Marbofloxacin', 'marbo', '마보', 'marbocyl'], ['Tramadol', 'tra', '트라마돌'],
    ['Tranexamic acid', 'tranexamic', 'TXA', '트라넥삼산'], ['Dalteparin', 'dalte', 'datle'],
    ['G-CSF', 'g-csf', 'gcsf', '류코스팀'],
    ['Hydroxocobalamin', 'hydroxo', 'hydrocobalamin', 'cobalamin', 'cobalamine', '코발라민', 'B12', '비타민B12'],
    ['Levetiracetam', 'leve'],
    ['Chlorpheniramine', 'chlorpheniramin', 'chlropheniramine', 'chloropheniramine', 'chlorpeniramine', '클로르페니라민'],
    ['Meloxicam', 'melo'], ['Meropenem', 'mero', 'mereopenem', '메로페넴'],
    ['Furosemide', 'furo', '퓨로세마이드', '라식스'],
    ['Cefotaxime', 'cefotaxim', '세포탁심'], ['Amikacin', '아미카신'],
    ['Esomeprazole', 'esome', 'esomeprazol', 'eosmeprazole', '에소메프라졸', '에소메'],
    ['Dexamethasone', 'dexa', '덱사', '덱사메타손'],
    ['Phenobarbital', 'pheno', '페노바비탈', '페노바르비탈'],
    ['Fuzapladib', 'fuza', 'fuzafladib', 'fuzapladip', '브렌다'],
    ['DPO', 'darbepoetin', '네스프', '다베포에틴'],
    ['Iron dextran', '프로롱갈'],
    ['Butorphanol', 'butor', 'buto', '부토파놀', '부토르파놀'],
    ['PDS', 'prednisolone', '프레드니솔론'],
    ['Clindamycin', 'clinda', '클린다마이신', '훌그램'],
  ];
  const byAlias = new Map();
  aliases.forEach(([name, ...other]) => {
    const record = drugs.find((d) => d.name.split(' (')[0] === name);
    if (record) [name, ...other].forEach((a) => byAlias.set(normalize(a), { ...record, name }));
  });
  // 차트에 앰플 표시(am, amp)가 약물명 뒤에 붙어도 같은 약물로 찾는다. 예: "vit k am"
  const find = (name) => byAlias.get(normalize(name)) ||
    byAlias.get(normalize(String(name || '').replace(/\s+(?:am|pm|amp|ampule|ampoule|앰플)\.?$/i, '')));
  const concentrations = new Map();
  const getConcentration = (name) => {
    const drug = find(name);
    return drug && (concentrations.get(drug.name) || { value: drug.conc, unit: drug.unit === 'IU' ? 'IU' : 'mg' });
  };
  const setConcentration = (name, value, unit) => {
    const drug = find(name);
    if (!drug || drug.unit === 'IU') return false;
    if (value === null) { concentrations.delete(drug.name); return true; }
    if (!Number.isFinite(Number(value)) || !(Number(value) > 0) || !['mg', 'ug'].includes(unit)) return false;
    concentrations.set(drug.name, { value: Number(value), unit });
    return true;
  };
  const volumeText = (n) => n >= 0.01 ? n.toFixed(2) : n.toPrecision(2);
  const calculate = (name, written, weight, instruction = '', overrides = {}) => {
    const drug = find(name);
    const fail = (reason) => ({ text: reason, basis: written || '', volume: null });
    let dose = String(overrides.written || written || '').replace(/\s/g, '').toLowerCase();
    dose = dose.replace(/units?\/kg$/, 'u/kg').replace(/mp$/, 'mpk');
    if (/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(dose)) dose += 'mpk';
    if (dose.startsWith('.')) dose = '0' + dose;
    // 달테파린은 IU 로만 처방한다. 차트의 "150ug/kg" 는 IU 오타로 확인받았다. mg 표기는 계속 막는다.
    if (drug && drug.name === 'Dalteparin') dose = dose.replace(/(?:ug|mcg)\/kg$/, 'iu/kg');
    // Conflicting or additional dosing instructions must not silently use a default.
    if (/용량 불일치/.test(instruction) && !overrides.written) return fail('용량 불일치');
    if (/희석 확인 필요/.test(instruction)) return fail('희석 확인 필요');
    const instructionWithoutDilution = String(instruction || '')
      .replace(/\d+(?:\.\d+)?\s*:\s*\d+(?:\.\d+)?\s*희석|\d+(?:\.\d+)?\s*배\s*희석/ig, ' ')
      .trim();
    if (/\d\s*(?:mpk|mg|ml|mcg|ug|iu|cc)|농도/i.test(instructionWithoutDilution) && !dose) {
      return fail('용량 확인 필요');
    }
    if (/^\d+(?:\.\d+)?(?:ml|cc)$/.test(dose)) {
      const volume = parseFloat(dose);
      return volume > 0 ? { volume, text: volumeText(volume) + ' mL', basis: '차트 mL' } : fail('용량 확인 필요');
    }
if (!drug && !dose) return fail('용량·역가 확인 필요');
    let value = drug && drug.dose, unit = drug && (drug.unit || 'mg'), perKg = true, perCat = false, origin = '기본';
    if (dose) {
      const match = dose.match(/^(\d+(?:\.\d+)?)(mpk|mg\/kg|gpk|ug\/kg|mcg\/kg|iu\/kg|u\/kg|ml\/kg|mg|mg\/dog|mg\/cat|ug\/cat|mcg\/cat)$/);
      if (!match) return fail('용량 확인 필요');
      value = Number(match[1]); origin = '차트';
      const u = match[2];
      perCat = /^(?:mg|ug|mcg)\/cat$/.test(u);
      perKg = !perCat && !['mg', 'mg/dog'].includes(u);
      unit = /^(iu|u)\//.test(u) ? 'IU' : /^(ug|mcg)\//.test(u) ? 'ug' : u === 'ml/kg' ? 'mL' : 'mg';
      if (u === 'gpk') value *= 1000;
    }
    const kg = /^\d+(?:\.\d+)? kg$/.test(weight || '') ? parseFloat(weight) : NaN;
    if (perKg && !(kg > 0)) return fail('체중 확인 필요');
    if (!(value > 0)) return fail('용량 확인 필요');
    const savedConc = drug && concentrations.get(drug.name);
    const manualConc = Number(overrides.concentration || savedConc?.value);
    const manualUnit = Number(overrides.concentration) > 0 ? overrides.concentrationUnit || '' : savedConc?.unit || '';
if (manualConc > 0 && !manualUnit) return fail('역가 단위 확인 필요');
if (!drug && !(manualConc > 0) && unit !== 'mL') return fail('역가 미등록');
    const drugUnit = drug && (drug.unit || 'mg');
    const massUnitPair = ['mg', 'ug'].includes(unit) && ['mg', 'ug'].includes(manualUnit);
    if (unit !== 'mL' && manualUnit && unit !== manualUnit && !massUnitPair) return fail('단위 확인 필요');
    if (unit !== 'mL' && !manualUnit && drug && ((unit === 'IU') !== (drugUnit === 'IU'))) return fail('단위 확인 필요');
    const conc = manualConc > 0 ? manualConc : drug && drug.conc;
if (unit !== 'mL' && !(conc > 0)) return fail('역가 확인 필요');
    const concentrationUnit = manualUnit || drugUnit;
    const conversion = !manualUnit && unit === 'ug' ? 0.001 :
      unit === 'ug' && concentrationUnit === 'mg' ? 0.001 :
        unit === 'mg' && concentrationUnit === 'ug' ? 1000 : 1;
    const volume = value * (perKg ? kg : 1) * conversion / (unit === 'mL' ? 1 : conc);
    const doseUnit = perCat ? (unit === 'ug' ? 'µg/cat' : unit + '/cat') :
      perKg ? (unit === 'mg' ? 'mpk' : unit === 'ug' ? 'µg/kg' : unit + '/kg') : unit;
    const doseText = value + ' ' + doseUnit + (origin === '기본' ? '(기본)' : '');
    const concText = unit === 'mL' ? '' : (manualConc > 0 ? conc + ' ' + concentrationUnit + '/mL' : (drug.concentrationLabel ||
      conc + (drugUnit === 'IU' ? ' IU/mL' : drugUnit === 'ug' ? ' µg/mL' : ' mg/mL')));
    const nonDefault = !!drug && origin === '차트' && perKg && unit === drugUnit && value !== drug.dose;
    return { volume, text: volumeText(volume) + ' mL', doseText, concText, nonDefault,
      basis: doseText + (concText ? ' · ' + concText : '') };
  };
  return { find, calculate, getConcentration, setConcentration,
    list: () => [...new Map([...byAlias.values()].map((drug) => [drug.name, drug])).values()] };
};
if (typeof module !== 'undefined') module.exports = createDoseEngine;
