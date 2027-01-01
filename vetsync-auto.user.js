// ==UserScript==
// @name         VetSync 처치표 자동 열기
// @namespace    https://github.com/chansvet
// @version      2.7.12
// @description  VetSync 화면에 채혈·주사 목록 버튼을 추가합니다. 조회만 하고 차트는 수정하지 않습니다.
// @match        https://vetsync4.vetu1.com/*
// @run-at       document-start
// @inject-into  auto
// @noframes
// @grant        none
// @updateURL    https://chansvet.github.io/vetsync-panel/vetsync-auto.meta.js
// @downloadURL  https://chansvet.github.io/vetsync-panel/vetsync-auto.user.js
// ==/UserScript==

(() => {
  const TRIGGER = 'vetsync-panel-auto-open';
  const STARTED_AT = 'vetsync-panel-auto-open-at';
  const AUTH_RETRY = 'vetsync-panel-auth-retry';
  const WAIT_LIMIT_MS = 15 * 60 * 1000;
  if (new URL(location.href).searchParams.get('vetsync-panel') === '1') {
    sessionStorage.setItem(TRIGGER, '1');
    sessionStorage.setItem(STARTED_AT, String(Date.now()));
  };
  const launchPanel = (buttonOnly) => {
    if (buttonOnly) window.__VETSYNC_BUTTON = true;
    else delete window.__VETSYNC_BUTTON;
    (() => {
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
    if (drug && drug.name === 'Dalteparin') dose = dose.replace(/(?:ug|mcg)\/kg$/, 'iu/kg');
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
    const doseEngine = createDoseEngine([
    {
    "name": "SAM (유니설암)",
    "dose": 22,
    "conc": 150,
    "sc": false,
    "note": ""
    },
    {
    "name": "Famotidine (모틴)",
    "dose": 1,
    "conc": 10,
    "sc": false,
    "note": "1 or 0.5 mg/kg"
    },
    {
    "name": "Maropitant",
    "dose": 1,
    "conc": 10,
    "sc": false,
    "note": ""
    },
    {
    "name": "Enrofloxacin (바이트릴)",
    "dose": 5,
    "conc": 25,
    "sc": true,
    "note": ""
    },
    {
    "name": "Vitamin K",
    "dose": 1,
    "conc": 10,
    "sc": true,
    "note": ""
    },
    {
    "name": "Metoclopramide",
    "dose": 0.5,
    "conc": 5,
    "sc": true,
    "note": ""
    },
    {
    "name": "Cefazolin",
    "dose": 22,
    "conc": 200,
    "sc": false,
    "note": ""
    },
    {
    "name": "Ondansetron",
    "dose": 0.5,
    "conc": 2,
    "sc": false,
    "note": ""
    },
    {
    "name": "Omeprazole",
    "dose": 1,
    "conc": 10,
    "sc": false,
    "note": "차광필요"
    },
    {
    "name": "Carprofen",
    "dose": 2.2,
    "conc": 50,
    "sc": true,
    "note": "2.2 or 4.4 mg/kg"
    },
    {
    "name": "Marbofloxacin (Marbocyl)",
    "dose": 2,
    "conc": 10,
    "sc": false,
    "note": ""
    },
    {
    "name": "Tramadol",
    "dose": 4,
    "conc": 50,
    "sc": false,
    "note": ""
    },
    {
    "name": "Tranexamic acid (트라넥삼산)",
    "dose": 10,
    "conc": 100,
    "sc": false,
    "note": ""
    },
    {
    "name": "Dalteparin",
    "dose": 150,
    "conc": 2500,
    "unit": "IU",
    "sc": true,
    "note": ""
    },
    {
    "name": "G-CSF (류코스팀)",
    "dose": 5,
    "conc": 0.25,
    "unit": "ug",
    "sc": true,
    "concentrationLabel": "150 µg/0.6 mL",
    "note": "0.02 mL/kg"
    },
    {
    "name": "Hydroxocobalamin",
    "dose": null,
    "conc": 2.5,
    "concentrationLabel": "2500 µg/mL",
    "sc": false,
    "note": ""
    },
    {
    "name": "Levetiracetam",
    "dose": null,
    "conc": 100,
    "sc": false,
    "note": ""
    },
    {
    "name": "Meloxicam",
    "dose": 0.1,
    "conc": 5,
    "sc": false,
    "note": ""
    },
    {
    "name": "Meropenem",
    "dose": 8.5,
    "conc": 50,
    "sc": false,
    "note": ""
    },
    {
    "name": "Furosemide",
    "dose": null,
    "conc": 10,
    "sc": false,
    "note": ""
    },
    {
    "name": "Cefotaxime",
    "dose": null,
    "conc": 200,
    "sc": false,
    "note": ""
    },
    {
    "name": "Amikacin",
    "dose": null,
    "conc": 125,
    "sc": false,
    "note": ""
    },
    {
    "name": "Esomeprazole",
    "dose": null,
    "conc": 10,
    "sc": false,
    "note": ""
    },
    {
    "name": "Dexamethasone",
    "dose": null,
    "conc": 5,
    "sc": false,
    "note": ""
    },
    {
    "name": "Phenobarbital",
    "dose": null,
    "conc": 100,
    "sc": false,
    "note": ""
    },
    {
    "name": "Fuzapladib",
    "dose": null,
    "conc": 4,
    "sc": false,
    "note": ""
    },
    {
    "name": "DPO",
    "dose": null,
    "conc": 0.04,
    "unit": "ug",
    "concentrationLabel": "40 µg/mL",
    "sc": true,
    "note": ""
    },
    {
    "name": "Iron dextran",
    "dose": null,
    "conc": 100,
    "sc": false,
    "note": "프로롱갈"
    },
    {
    "name": "Butorphanol",
    "dose": null,
    "conc": 1,
    "sc": false,
    "note": ""
    },
    {
    "name": "PDS",
    "dose": null,
    "conc": 10,
    "sc": true,
    "note": ""
    },
    {
    "name": "Clindamycin",
    "dose": null,
    "conc": 150,
    "sc": false,
    "note": "훌그램 300mg/2mL"
    },
    {
    "name": "Chlorpheniramine",
    "dose": 0.2,
    "conc": 2,
    "sc": false
    }
    ]
    );
    const calculatorDocument = "<!DOCTYPE html>\n<html lang=\"ko\">\n<head>\n<meta charset=\"UTF-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no\">\n<meta http-equiv=\"Cache-Control\" content=\"no-cache, no-store, must-revalidate\">\n<meta http-equiv=\"Pragma\" content=\"no-cache\">\n<meta http-equiv=\"Expires\" content=\"0\">\n<meta name=\"apple-mobile-web-app-capable\" content=\"yes\">\n<meta name=\"apple-mobile-web-app-status-bar-style\" content=\"black-translucent\">\n<title>약물 용량 계산기</title>\n<style>\n  :root {\n    --bg:        #f4f4f5;\n    --surface:   #ffffff;\n    --raised:    #fafafa;\n    --line:      #e4e4e7;\n    --line-2:    #d4d4d8;\n    --ink:       #18181b;\n    --ink-2:     #52525b;\n    --ink-3:     #a1a1aa;\n    --accent:    #1d4ed8;\n    --accent-2:  #eef2ff;\n    --sc:        #be123c;\n    --sc-2:      #fff1f2;\n    --set:       #6d28d9;\n    --set-2:     #f5f3ff;\n    --warn:      #a16207;\n    --radius:    8px;\n  }\n\n  * { margin: 0; padding: 0; box-sizing: border-box; }\n\n  /* 숫자 입력칸의 상하 화살표 제거 (좁은 화면에서 폭을 잡아먹음) */\n  input[type=number]::-webkit-outer-spin-button,\n  input[type=number]::-webkit-inner-spin-button {\n    -webkit-appearance: none; margin: 0;\n  }\n  input[type=number] { -moz-appearance: textfield; appearance: textfield; }\n\n  /* 수치는 자릿수가 흔들리지 않게 고정폭 숫자를 쓴다 */\n  .num { font-variant-numeric: tabular-nums; font-feature-settings: \"tnum\" 1; }\n\n  body {\n    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;\n    background: var(--bg);\n    color: var(--ink);\n    min-height: 100vh;\n    padding-bottom: 76px;\n    -webkit-font-smoothing: antialiased;\n    -moz-osx-font-smoothing: grayscale;\n  }\n\n  /* ── 헤더 ── */\n  .header {\n    background: rgba(255,255,255,0.88);\n    backdrop-filter: saturate(180%) blur(12px);\n    -webkit-backdrop-filter: saturate(180%) blur(12px);\n    border-bottom: 1px solid var(--line);\n    padding: 8px 14px;\n    position: sticky; top: 0; z-index: 100;\n    display: flex; justify-content: space-between; align-items: center;\n  }\n  .header-left h1 {\n    font-size: 15px; font-weight: 650; color: var(--ink);\n    letter-spacing: -0.015em;\n  }\n  .header-left p { font-size: 11px; color: var(--ink-3); margin-top: 1px; }\n  #buildTag { color: var(--line-2); }\n  .header-actions { display: flex; align-items: center; gap: 6px; }\n  .reset-btn, .settings-btn {\n    background: var(--surface);\n    border: 1px solid var(--line);\n    border-radius: 7px;\n    height: 32px;\n    color: var(--ink-2);\n    cursor: pointer;\n    -webkit-tap-highlight-color: transparent;\n    display: flex; align-items: center; justify-content: center;\n  }\n  .reset-btn { padding: 0 10px; font-size: 12.5px; font-weight: 550; white-space: nowrap; }\n  .settings-btn { width: 32px; }\n  .settings-btn svg { width: 16px; height: 16px; }\n  .reset-btn:active, .settings-btn:active { background: var(--bg); }\n\n  /* ── 체중 ── */\n  .weight-section {\n    background: var(--surface);\n    border: 1px solid var(--line);\n    border-radius: var(--radius);\n    margin: 8px 10px;\n    padding: 7px 10px;\n    overflow: hidden;\n    display: flex; align-items: center; gap: 10px;\n  }\n  .weight-section label {\n    font-size: 12.5px; font-weight: 550; color: var(--ink-2);\n    flex-shrink: 0; letter-spacing: -0.01em;\n  }\n  .weight-input-wrap {\n    display: flex; align-items: baseline; gap: 6px;\n    flex: 1; min-width: 0;\n  }\n  .weight-input-wrap input {\n    flex: 1; min-width: 0; width: 0;\n    font-size: 25px; font-weight: 680;\n    font-variant-numeric: tabular-nums;\n    letter-spacing: -0.02em;\n    padding: 2px 8px;\n    border: none; border-bottom: 1.5px solid var(--line);\n    border-radius: 0;\n    text-align: center; color: var(--ink);\n    background: transparent;\n    outline: none;\n    transition: border-color 0.15s;\n  }\n  .weight-input-wrap input::placeholder { color: var(--line-2); font-weight: 500; }\n  .weight-input-wrap input:focus { border-bottom-color: var(--accent); }\n  .weight-input-wrap span {\n    font-size: 14px; font-weight: 600; color: var(--ink-3); flex-shrink: 0;\n  }\n\n  /* ── 검색 ── */\n  .search-section { margin: 0 10px; position: relative; }\n  .search-section input {\n    width: 100%;\n    padding: 7px 12px 7px 32px;\n    border: 1px solid var(--line);\n    border-radius: 7px;\n    font-size: 13.5px;\n    background: var(--surface);\n    color: var(--ink);\n    outline: none;\n    transition: border-color 0.15s;\n  }\n  .search-section input::placeholder { color: var(--ink-3); }\n  .search-section input:focus { border-color: var(--accent); }\n  .search-icon {\n    position: absolute; left: 10px; top: 50%;\n    transform: translateY(-50%);\n    color: var(--ink-3);\n    display: flex; pointer-events: none;\n  }\n  .search-icon svg { width: 14px; height: 14px; }\n\n  /* ── 탭 (세그먼트 컨트롤) ── */\n  .tabs {\n    display: flex; gap: 2px;\n    margin: 8px 10px 0;\n    background: #e8e8ea;\n    padding: 2px;\n    border-radius: 8px;\n  }\n  .tab {\n    flex: 1; padding: 6px 6px;\n    border: none; border-radius: 6px;\n    background: transparent; color: var(--ink-2);\n    font-size: 13px; font-weight: 600;\n    letter-spacing: -0.01em;\n    cursor: pointer;\n    display: flex; align-items: center; justify-content: center; gap: 5px;\n    -webkit-tap-highlight-color: transparent;\n    transition: background 0.15s, color 0.15s;\n  }\n  .tab.active {\n    background: var(--surface); color: var(--ink);\n    box-shadow: 0 1px 2px rgba(0,0,0,0.05);\n  }\n  .tab-count {\n    font-size: 11px; font-weight: 550; color: var(--ink-3);\n    font-variant-numeric: tabular-nums;\n  }\n  .tab-badge {\n    min-width: 16px; height: 16px; padding: 0 4px;\n    border-radius: 8px;\n    background: var(--accent); color: white;\n    font-size: 10px; font-weight: 650;\n    font-variant-numeric: tabular-nums;\n    display: inline-flex; align-items: center; justify-content: center;\n  }\n  .tab[data-tab=\"anes\"] .tab-badge { background: var(--set); }\n\n  .empty-hint {\n    text-align: center; color: var(--ink-3);\n    font-size: 13px; line-height: 1.7; padding: 32px 16px;\n  }\n  .empty-hint .link {\n    color: var(--accent); font-weight: 600;\n    border-bottom: 1px solid currentColor;\n    cursor: pointer; -webkit-tap-highlight-color: transparent;\n  }\n\n  /* ── 약물 카드 ── */\n  .drug-list { margin: 8px 10px; }\n\n  .drug-card {\n    background: var(--surface);\n    border: 1px solid var(--line);\n    border-radius: var(--radius);\n    margin-bottom: 4px;\n    overflow: hidden;\n    transition: border-color 0.15s;\n  }\n  .drug-card.selected { border-color: var(--accent); }\n  .drug-card.sc-drug { border-left: 3px solid var(--sc); }\n  .drug-card.sc-drug.selected { border-color: var(--sc); border-left-width: 3px; }\n  .drug-card.combo-drug { border-left: 3px solid var(--set); }\n  .drug-card.combo-drug.selected { border-color: var(--set); border-left-width: 3px; }\n\n  .drug-header {\n    display: flex; align-items: center;\n    padding: 8px 11px;\n    min-height: 44px;\n    cursor: pointer;\n    -webkit-tap-highlight-color: transparent;\n  }\n  .drug-checkbox {\n    width: 19px; height: 19px;\n    border: 1.5px solid var(--line-2);\n    border-radius: 5px;\n    margin-right: 10px;\n    flex-shrink: 0;\n    display: flex; align-items: center; justify-content: center;\n    transition: all 0.15s;\n  }\n  .drug-card.selected .drug-checkbox { background: var(--accent); border-color: var(--accent); }\n  .drug-card.sc-drug.selected .drug-checkbox { background: var(--sc); border-color: var(--sc); }\n  .drug-card.combo-drug.selected .drug-checkbox { background: var(--set); border-color: var(--set); }\n  .drug-checkbox::after {\n    content: ''; display: none;\n    width: 5px; height: 9px;\n    border: solid white; border-width: 0 2px 2px 0;\n    transform: rotate(45deg); margin-top: -2px;\n  }\n  .drug-card.selected .drug-checkbox::after { display: block; }\n\n  .drug-name-area { flex: 1; min-width: 0; }\n  .drug-name {\n    font-size: 15px; font-weight: 600; color: var(--ink);\n    letter-spacing: -0.015em; line-height: 1.3;\n  }\n  .drug-note {\n    font-size: 11.5px; color: var(--warn); font-weight: 550;\n    margin-top: 2px; line-height: 1.3;\n  }\n\n  /* ── 배지 ── */\n  .sc-badge, .combo-badge, .tab-tag, .fixed-badge {\n    display: inline-block; vertical-align: 1px;\n    font-size: 9.5px; font-weight: 700;\n    letter-spacing: 0.04em; text-transform: uppercase;\n    padding: 1.5px 5px; border-radius: 3px; margin-left: 6px;\n  }\n  .sc-badge    { background: var(--sc-2);     color: var(--sc); }\n  .combo-badge { background: var(--set-2);    color: var(--set); }\n  .tab-tag     { background: var(--set-2);    color: var(--set); }\n  .fixed-badge { background: #f4f4f5;         color: var(--ink-3); }\n\n  /* ── 상세 ── */\n  .drug-detail {\n    display: none;\n    padding: 0 11px 11px;\n    border-top: 1px solid var(--line);\n  }\n  .drug-card.selected .drug-detail { display: block; }\n\n  .combo-item { padding-top: 9px; }\n  .combo-item + .combo-item {\n    margin-top: 9px;\n    border-top: 1px solid var(--line);\n  }\n  .combo-item-name {\n    font-size: 13px; font-weight: 650; color: var(--ink);\n    letter-spacing: -0.01em;\n  }\n  .combo-item-note {\n    font-size: 11.5px; color: var(--warn); font-weight: 550; margin-top: 2px;\n  }\n\n  .detail-row {\n    display: flex; align-items: center; justify-content: space-between;\n    padding: 6px 0;\n  }\n  .detail-value {\n    font-size: 13.5px; font-weight: 600; color: var(--ink-2);\n    font-variant-numeric: tabular-nums;\n  }\n  .dose-input {\n    width: 74px; padding: 4px 8px;\n    border: 1px solid var(--line); border-radius: 6px;\n    font-size: 13.5px; font-weight: 600;\n    font-variant-numeric: tabular-nums;\n    text-align: right; color: var(--ink);\n    background: var(--surface); outline: none;\n    transition: border-color 0.15s;\n  }\n  .dose-input:focus { border-color: var(--accent); }\n  .dose-unit { font-size: 11.5px; color: var(--ink-3); margin-left: 5px; font-weight: 500; }\n\n  /* 용량 고정 약물은 입력칸 대신 값만 보여준다 */\n  .dose-fixed {\n    display: inline-block; padding: 4px 9px;\n    background: var(--raised); border: 1px solid var(--line);\n    border-radius: 6px;\n    font-size: 13.5px; font-weight: 650; color: var(--ink-2);\n    font-variant-numeric: tabular-nums;\n  }\n\n  .result-row {\n    background: var(--raised);\n    border: 1px solid var(--line);\n    border-radius: 6px;\n    padding: 8px 11px; margin-top: 5px;\n    display: flex; align-items: center; justify-content: space-between;\n  }\n  .result-label { font-size: 12.5px; color: var(--ink-2); font-weight: 550; }\n  .result-value {\n    font-size: 24px; font-weight: 700; color: var(--accent);\n    font-variant-numeric: tabular-nums; letter-spacing: -0.02em;\n  }\n  .drug-card.sc-drug .result-value { color: var(--sc); }\n  .result-unit { font-size: 12.5px; font-weight: 600; color: var(--ink-3); margin-left: 4px; }\n\n  .compact-result {\n    display: flex; align-items: baseline; gap: 5px; margin-top: 5px;\n  }\n  .compact-label { font-size: 11.5px; color: var(--ink-3); font-weight: 500; }\n  .compact-value {\n    font-size: 15px; font-weight: 700; color: var(--ink-2);\n    font-variant-numeric: tabular-nums;\n  }\n  .compact-unit { font-size: 11.5px; font-weight: 550; color: var(--ink-3); }\n\n  .recipe-row { align-items: flex-start; gap: 10px; }\n  .recipe-value {\n    font-size: 14px; font-weight: 650; color: var(--accent);\n    text-align: right; line-height: 1.4; letter-spacing: -0.01em;\n  }\n\n  /* ── 하단 바 ── */\n  .summary-bar {\n    position: fixed; bottom: 0; left: 0; right: 0;\n    background: rgba(255,255,255,0.9);\n    backdrop-filter: saturate(180%) blur(12px);\n    -webkit-backdrop-filter: saturate(180%) blur(12px);\n    border-top: 1px solid var(--line);\n    padding: 9px 12px calc(9px + env(safe-area-inset-bottom));\n    display: none; z-index: 100;\n  }\n  .summary-bar.visible { display: block; }\n  .summary-btn {\n    width: 100%; padding: 12px;\n    background: var(--ink); color: white;\n    border: none; border-radius: 8px;\n    font-size: 14.5px; font-weight: 600;\n    letter-spacing: -0.01em; cursor: pointer;\n  }\n  .summary-btn:active { background: #3f3f46; }\n\n  /* ── 모달 ── */\n  .modal-overlay {\n    display: none; position: fixed; inset: 0;\n    background: rgba(0,0,0,0.4); z-index: 200;\n    align-items: flex-end; justify-content: center;\n  }\n  .modal-overlay.visible { display: flex; }\n  .modal {\n    background: var(--surface); border-radius: 14px 14px 0 0;\n    width: 100%; max-width: 500px; max-height: 88vh;\n    overflow-y: auto; padding: 18px 16px calc(18px + env(safe-area-inset-bottom));\n    animation: slideUp 0.25s cubic-bezier(0.32, 0.72, 0, 1);\n  }\n  @keyframes slideUp {\n    from { transform: translateY(100%); }\n    to { transform: translateY(0); }\n  }\n  .modal-title {\n    font-size: 16px; font-weight: 650; margin-bottom: 14px;\n    letter-spacing: -0.015em;\n    display: flex; justify-content: space-between; align-items: center;\n  }\n  .modal-close {\n    background: var(--bg); border: none; border-radius: 50%;\n    width: 28px; height: 28px; font-size: 15px; cursor: pointer;\n    color: var(--ink-2);\n    display: flex; align-items: center; justify-content: center;\n  }\n\n  .summary-item { padding: 11px 0; border-bottom: 1px solid var(--line); }\n  .summary-item:last-child { border-bottom: none; }\n  .summary-drug-name {\n    font-size: 15px; font-weight: 650; color: var(--ink);\n    margin-bottom: 3px; letter-spacing: -0.015em;\n  }\n  .summary-detail {\n    font-size: 12.5px; color: var(--ink-3);\n    font-variant-numeric: tabular-nums;\n  }\n  .summary-dose {\n    font-size: 20px; font-weight: 700; color: var(--accent);\n    margin-top: 3px; font-variant-numeric: tabular-nums;\n    letter-spacing: -0.02em;\n  }\n  .summary-item.sc .summary-dose { color: var(--sc); }\n  .summary-sub {\n    padding: 7px 0 0 11px;\n    border-left: 2px solid var(--line);\n    margin-top: 7px;\n  }\n  .summary-recipe {\n    font-size: 12.5px; color: var(--accent); margin-top: 2px; font-weight: 550;\n  }\n  .summary-sub-name { font-size: 13px; font-weight: 600; color: var(--ink-2); }\n  .summary-sub .summary-dose { font-size: 17px; }\n\n  /* ── 설정 ── */\n  .settings-drug-item {\n    display: flex; align-items: center; gap: 8px;\n    padding: 9px 0; border-bottom: 1px solid var(--line);\n  }\n  .settings-drug-item:last-child { border-bottom: none; }\n  .settings-drug-info { flex: 1; min-width: 0; }\n  .settings-drug-name { font-size: 13.5px; font-weight: 600; color: var(--ink); }\n  .settings-drug-meta {\n    font-size: 11px; color: var(--ink-3); margin-top: 2px;\n    font-variant-numeric: tabular-nums; line-height: 1.4;\n  }\n  .settings-drug-actions { display: flex; gap: 5px; flex-shrink: 0; }\n  .btn-icon {\n    width: 30px; height: 30px;\n    border: 1px solid var(--line); border-radius: 7px;\n    font-size: 13px; cursor: pointer;\n    background: var(--surface);\n    display: flex; align-items: center; justify-content: center;\n    -webkit-tap-highlight-color: transparent;\n  }\n  .btn-edit { color: var(--accent); }\n  .btn-delete { color: var(--sc); }\n  .btn-up, .btn-down { color: var(--ink-3); }\n\n  .add-form {\n    background: var(--raised);\n    border: 1px solid var(--line);\n    border-radius: var(--radius);\n    padding: 13px; margin-bottom: 14px;\n  }\n  .add-form-title {\n    font-size: 13px; font-weight: 650; color: var(--ink);\n    margin-bottom: 10px; letter-spacing: -0.01em;\n  }\n  .form-row { display: flex; gap: 8px; margin-bottom: 7px; align-items: center; }\n  .form-row label {\n    font-size: 11.5px; color: var(--ink-3); font-weight: 550;\n    width: 50px; flex-shrink: 0;\n  }\n  .form-row input[type=\"text\"],\n  .form-row input[type=\"number\"],\n  .form-row select {\n    flex: 1; min-width: 0; padding: 7px 9px;\n    border: 1px solid var(--line); border-radius: 7px;\n    font-size: 13.5px; outline: none;\n    background: var(--surface); color: var(--ink);\n    transition: border-color 0.15s;\n  }\n  .form-row input:focus, .form-row select:focus { border-color: var(--accent); }\n  .sc-toggle {\n    display: flex; align-items: center; gap: 6px;\n    font-size: 12.5px; color: var(--ink-2); cursor: pointer;\n  }\n  .sc-toggle input[type=\"checkbox\"] {\n    width: 17px; height: 17px; accent-color: var(--accent);\n  }\n  .form-actions { display: flex; gap: 8px; margin-top: 10px; }\n  .btn-action {\n    flex: 1; padding: 10px; border: none; border-radius: 7px;\n    font-size: 13.5px; font-weight: 600; cursor: pointer;\n  }\n  .btn-save { background: var(--ink); color: white; }\n  .btn-cancel { background: var(--surface); color: var(--ink-2); border: 1px solid var(--line); }\n  .btn-reset {\n    width: 100%; padding: 10px; margin-top: 12px;\n    background: var(--surface); border: 1px solid var(--line); border-radius: 7px;\n    font-size: 12.5px; color: var(--ink-3); cursor: pointer; font-weight: 550;\n  }\n\n  .combo-form-title {\n    font-size: 11.5px; font-weight: 700; color: var(--set);\n    letter-spacing: 0.03em; text-transform: uppercase;\n    margin: 12px 0 7px;\n  }\n  .form-item {\n    background: var(--surface); border: 1px solid var(--line);\n    border-radius: 7px; padding: 10px; margin-bottom: 7px;\n  }\n  .form-item-head { display: flex; gap: 6px; align-items: center; margin-bottom: 7px; }\n  .form-item-head input {\n    flex: 1; min-width: 0; padding: 7px 9px;\n    border: 1px solid var(--line); border-radius: 7px;\n    font-size: 13.5px; outline: none; color: var(--ink);\n  }\n  .form-item .form-row { margin-bottom: 6px; }\n  .form-item .form-row label { width: 44px; font-size: 11px; }\n  .btn-add-item {\n    width: 100%; padding: 9px;\n    border: 1px dashed var(--line-2); border-radius: 7px;\n    background: var(--surface); color: var(--set);\n    font-size: 12.5px; font-weight: 600; cursor: pointer;\n  }\n\n  @media (min-width: 600px) {\n    .drug-list, .weight-section, .search-section, .tabs {\n      max-width: 560px; margin-left: auto; margin-right: auto;\n    }\n  }\n</style>\n</head>\n<body>\n\n<div class=\"header\">\n  <div class=\"header-left\">\n    <h1>Vet Drug Calculator</h1>\n    <p>수의 약물 용량 계산기 <span id=\"buildTag\"></span></p>\n  </div>\n  <div class=\"header-actions\">\n    <button class=\"reset-btn\" data-vc-click=\"resetAll()\">전체 초기화</button>\n    <button class=\"settings-btn\" data-vc-click=\"openSettings()\" aria-label=\"설정\">\n      <svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\"\n        stroke-linecap=\"round\" stroke-linejoin=\"round\">\n        <circle cx=\"12\" cy=\"12\" r=\"3\"/>\n        <path d=\"M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z\"/>\n      </svg>\n    </button>\n  </div>\n</div>\n\n<div class=\"weight-section\">\n  <label>환자 체중</label>\n  <div class=\"weight-input-wrap\">\n    <input type=\"number\" id=\"weightInput\" placeholder=\"0.0\" step=\"0.1\" min=\"0\" inputmode=\"decimal\">\n    <span>kg</span>\n  </div>\n</div>\n\n<div class=\"search-section\">\n  <span class=\"search-icon\">\n    <svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\"\n      stroke-linecap=\"round\" stroke-linejoin=\"round\">\n      <circle cx=\"11\" cy=\"11\" r=\"7\"/><path d=\"m20 20-3.5-3.5\"/>\n    </svg>\n  </span>\n  <input type=\"text\" id=\"searchInput\" placeholder=\"약물 검색...\">\n</div>\n\n<div class=\"tabs\" id=\"tabBar\"></div>\n\n<div id=\"drugContainer\"></div>\n\n<div class=\"summary-bar\" id=\"summaryBar\">\n  <button class=\"summary-btn\" data-vc-click=\"openSummary()\">\n    <span id=\"selectedCount\">0</span>개 약물 선택됨 - 요약 보기\n  </button>\n</div>\n\n<!-- 투약 요약 모달 -->\n<div class=\"modal-overlay\" id=\"modalOverlay\" data-vc-click=\"closeSummary(event)\">\n  <div class=\"modal\" data-vc-click=\"event.stopPropagation()\">\n    <div class=\"modal-title\">\n      <span>투약 요약</span>\n      <button class=\"modal-close\" data-vc-click=\"closeSummary()\">&times;</button>\n    </div>\n    <div id=\"summaryContent\"></div>\n  </div>\n</div>\n\n<!-- 설정 모달 -->\n<div class=\"modal-overlay\" id=\"settingsOverlay\" data-vc-click=\"closeSettings(event)\">\n  <div class=\"modal\" data-vc-click=\"event.stopPropagation()\">\n    <div class=\"modal-title\">\n      <span>약물 관리</span>\n      <button class=\"modal-close\" data-vc-click=\"closeSettings()\">&times;</button>\n    </div>\n    <div id=\"settingsContent\"></div>\n  </div>\n</div>\n\n\n</body>\n</html>\n";
    const startCalculator = (document, window, localStorage, location, history) => {
    const BUILD = 17;
    const DEFAULT_DRUGS = [
    { name: "SAM (유니설암)", dose: 22, conc: 150, sc: false, note: "" },
    { name: "Famotidine (모틴)", dose: 1, conc: 10, sc: false, note: "1 or 0.5 mg/kg" },
    { name: "Maropitant", dose: 1, conc: 10, sc: false, note: "" },
    { name: "Enrofloxacin (바이트릴)", dose: 5, conc: 25, sc: true, note: "" },
    { name: "Vitamin K", dose: 1, conc: 10, sc: true, note: "" },
    { name: "Metoclopramide", dose: 0.5, conc: 5, sc: true, note: "" },
    { name: "Cefazolin", dose: 22, conc: 200, sc: false, note: "" },
    { name: "Ondansetron", dose: 0.5, conc: 2, sc: false, note: "" },
    { name: "Omeprazole", dose: 1, conc: 10, sc: false, note: "차광필요" },
    { name: "Carprofen", dose: 2.2, conc: 50, sc: true, note: "2.2 or 4.4 mg/kg" },
    { name: "Marbofloxacin (Marbocyl)", dose: 2, conc: 10, sc: false, note: "" },
    { name: "Tramadol", dose: 4, conc: 50, sc: false, note: "" },
    { name: "Tranexamic acid (트라넥삼산)", dose: 10, conc: 100, sc: false, note: "" },
    { name: "Dalteparin", dose: 150, conc: 2500, unit: "IU", sc: true, note: "" },
    { name: "G-CSF (류코스팀)", dose: 5, conc: 0.25, unit: "ug", sc: true,
    concentrationLabel: "150 µg/0.6 mL", note: "0.02 mL/kg" },
    { name: "Hydroxocobalamin", dose: null, conc: 2.5, concentrationLabel: "2500 µg/mL", sc: false, note: "" },
    { name: "Levetiracetam", dose: null, conc: 100, sc: false, note: "" },
    { name: "Meloxicam", dose: 0.1, conc: 5, sc: false, note: "" },
    { name: "Meropenem", dose: 8.5, conc: 50, sc: false, note: "" },
    { name: "Furosemide", dose: null, conc: 10, sc: false, note: "" },
    { name: "Medetomidine (도미토)", dose: 10, conc: 1, unit: "ug", sc: false,
    tab: "anes", fixed: false, note: "5–20 µg/kg" },
    {
    name: "항암·수혈 전처치", combo: true, note: "항암 / 수혈 전 투여",
    items: [
    { name: "Chlorpheniramine", dose: 0.2, conc: 2, sc: false },
    { name: "Maropitant", dose: 1, conc: 10, sc: false },
    ],
    },
    {
    name: "CT 전처치", combo: true, note: "",
    items: [
    { name: "Butorphanol", dose: 0.1, conc: 1, sc: false },
    { name: "Propofol", dose: 6, conc: 10, sc: false },
    ],
    },
    {
    name: "MRI 전처치 (강아지)", combo: true, note: "",
    items: [
    { name: "Butorphanol", dose: 0.1, conc: 1, sc: false },
    { name: "Midazolam", dose: 0.2, conc: 1, sc: false },
    { name: "Propofol", dose: 6, conc: 10, sc: false },
    ],
    },
    {
    name: "MRI 전처치 (고양이)", combo: true, note: "",
    items: [
    { name: "Butorphanol", dose: 0.1, conc: 1, sc: false },
    { name: "Propofol", dose: 6, conc: 10, sc: false },
    ],
    },
    {
    name: "DK (Medetomidine + Ketamine)", combo: true, fixed: true, note: "합제로 섞어서 투여",
    items: [
    { name: "Domitor (Medetomidine)", dose: 10, conc: 1, unit: "ug", sc: false,
    note: "양이 적어 인슐린 주사기로" },
    { name: "Ketamine", dose: 0.1, conc: 0, unit: "mL", sc: false, note: "" },
    ],
    },
    {
    name: "Rocuronium 전처치", combo: true, fixed: true, tab: "anes", note: "",
    items: [
    { name: "IV bolus loading", dose: 0.2, conc: 10, unit: "mg", sc: false,
    note: "0.02 mL/kg" },
    { name: "CRI", dose: 1, conc: 0, unit: "mLhr", sc: false, note: "",
    recipe: "100 mL NS + rocuronium 2 mL" },
    { name: "Pyridostigmine (길항제)", dose: 0.25, conc: 5, unit: "mg", sc: false, note: "" },
    ],
    },
    ];
    const DEFAULTS_VERSION = 14;
    const BACKFILL_FIELDS = ['unit', 'tab', 'fixed', 'concentrationLabel'];
    const LEGACY_NOTES = { "Dalteparin": "단위는 mg가 아닌 IU" };
    function backfillDefaults(list) {
    const byName = new Map(DEFAULT_DRUGS.map(d => [d.name, d]));
    list.forEach(d => {
    const def = byName.get(d.name);
    if (!def) return;
    BACKFILL_FIELDS.forEach(f => {
    if (def[f] !== undefined && d[f] === undefined) d[f] = def[f];
    });
    if (LEGACY_NOTES[d.name] !== undefined && d.note === LEGACY_NOTES[d.name]) {
    d.note = def.note;
    }
    if (d.combo && def.combo && Array.isArray(d.items)) {
    const have = new Set(d.items.map(it => it.name));
    def.items.forEach(it => {
    if (!have.has(it.name)) d.items.push(JSON.parse(JSON.stringify(it)));
    });
    const defByName = new Map(def.items.map(it => [it.name, it]));
    d.items.forEach(it => {
    const di = defByName.get(it.name);
    if (!di || !di.recipe || it.recipe) return;
    it.recipe = di.recipe;
    if (it.note === di.recipe) it.note = '';
    });
    }
    });
    }
    let drugs = loadDrugs();
    let selectedDrugs = new Set();
    let drugDoses = {};
    function loadDrugs() {
    const saved = localStorage.getItem('vet_drugs');
    if (!saved) {
    localStorage.setItem('vet_drugs_version', String(DEFAULTS_VERSION));
    return JSON.parse(JSON.stringify(DEFAULT_DRUGS));
    }
    const list = JSON.parse(saved);
    const savedVersion = parseInt(localStorage.getItem('vet_drugs_version') || '1', 10);
    if (savedVersion < DEFAULTS_VERSION) {
    backfillDefaults(list);
    const existing = new Set(list.map(d => d.name));
    DEFAULT_DRUGS.forEach(d => {
    if (!existing.has(d.name)) list.push(JSON.parse(JSON.stringify(d)));
    });
    localStorage.setItem('vet_drugs', JSON.stringify(list));
    localStorage.setItem('vet_drugs_version', String(DEFAULTS_VERSION));
    }
    return list;
    }
    function saveDrugs() {
    localStorage.setItem('vet_drugs', JSON.stringify(drugs));
    localStorage.setItem('vet_drugs_version', String(DEFAULTS_VERSION));
    }
    function initDoses() {
    drugDoses = {};
    drugs.forEach((d, i) => {
    drugDoses[i] = d.combo ? d.items.map(it => it.dose) : d.dose;
    });
    }
    initDoses();
    function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
    }
    const TABS = { drug: '약물', anes: '마취 및 전처치' };
    function tabOf(drug) {
    return TABS[drug.tab] ? drug.tab : (drug.combo ? 'anes' : 'drug');
    }
    let activeTab = 'drug';
    function switchTab(tab) {
    activeTab = tab;
    renderDrugs(document.getElementById('searchInput').value);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    function renderTabs(counts) {
    const selectedIn = key => Array.from(selectedDrugs)
    .filter(i => drugs[i] && tabOf(drugs[i]) === key).length;
    const tab = key => {
    const sel = selectedIn(key);
    return `
    <button class="tab${activeTab === key ? ' active' : ''}" data-tab="${key}"
    data-vc-click="switchTab('${key}')">
    ${TABS[key]}
    <span class="tab-count">${counts[key]}</span>
    ${sel > 0 ? '<span class="tab-badge">' + sel + '</span>' : ''}
    </button>
    `;
    };
    document.getElementById('tabBar').innerHTML = tab('drug') + tab('anes');
    }
    function renderDrugs(filter = '') {
    const container = document.getElementById('drugContainer');
    container.innerHTML = '';
    const lowerFilter = filter.toLowerCase();
    const matched = drugs
    .map((drug, idx) => ({ drug, idx }))
    .filter(x => !filter || matchesFilter(x.drug, lowerFilter));
    const inTab = key => matched.filter(x => tabOf(x.drug) === key);
    const shown = inTab(activeTab);
    const otherKey = activeTab === 'anes' ? 'drug' : 'anes';
    const otherCount = inTab(otherKey).length;
    renderTabs({ drug: inTab('drug').length, anes: inTab('anes').length });
    if (shown.length === 0) {
    container.innerHTML = `
    <div class="empty-hint">
    ${filter ? '검색 결과가 없습니다.' : '항목이 없습니다.'}
    ${otherCount > 0
    ? '<br><span class="link" data-vc-click="switchTab(\'' + otherKey + '\')">'
    + TABS[otherKey] + ' 탭에 ' + otherCount + '개 있습니다</span>'
    : ''}
    </div>
    `;
    return;
    }
    const listEl = document.createElement('div');
    listEl.className = 'drug-list';
    container.appendChild(listEl);
    const weight = parseFloat(document.getElementById('weightInput').value) || 0;
    shown.forEach(({ drug, idx }) => {
    const card = document.createElement('div');
    card.className = 'drug-card'
    + (drug.combo ? ' combo-drug' : (drug.sc ? ' sc-drug' : ''))
    + (selectedDrugs.has(idx) ? ' selected' : '');
    const badge = drug.combo
    ? '<span class="combo-badge">SET</span>'
    : (drug.sc ? '<span class="sc-badge">SC</span>' : '');
    card.innerHTML = `
    <div class="drug-header" data-vc-click="toggleDrug(${idx})">
    <div class="drug-checkbox"></div>
    <div class="drug-name-area">
    <div class="drug-name">${escapeHtml(drug.name)}${badge}</div>
    ${drug.note ? '<div class="drug-note">' + escapeHtml(drug.note) + '</div>' : ''}
    </div>
    </div>
    <div class="drug-detail">
    ${drug.combo ? renderComboDetail(drug, idx, weight) : renderSingleDetail(drug, idx, weight)}
    </div>
    `;
    listEl.appendChild(card);
    });
    }
    function matchesFilter(drug, lowerFilter) {
    if (drug.name.toLowerCase().includes(lowerFilter)) return true;
    if (drug.combo) return drug.items.some(it => it.name.toLowerCase().includes(lowerFilter));
    return false;
    }
    const UNITS = {
    mg:   { dose: 'mg/kg',      conc: 'mg/mL', amount: 'mg', toMg: 1,     result: 'mL',    resultLabel: '투여량 (Volume)' },
    ug:   { dose: 'µg/kg',      conc: 'mg/mL', amount: 'µg', toMg: 0.001, result: 'mL',    resultLabel: '투여량 (Volume)' },
    IU:   { dose: 'IU/kg',      conc: 'IU/mL', amount: 'IU', toMg: 1,     result: 'mL',    resultLabel: '투여량 (Volume)' },
    mL:   { dose: 'mL/kg',      conc: null,    amount: null, toMg: null,  result: 'mL',    resultLabel: '투여량 (Volume)' },
    mLhr: { dose: 'mL/kg/hr',   conc: null,    amount: null, toMg: null,  result: 'mL/hr', resultLabel: '속도 (Rate)' },
    };
    const DIRECT_UNITS = ['mL', 'mLhr'];
    function unitOf(entry) { return UNITS[entry.unit] ? entry.unit : 'mg'; }
    function calcVolume(entry, dose, weight) {
    const u = unitOf(entry);
    if (DIRECT_UNITS.includes(u)) return dose * weight;
    return (dose * UNITS[u].toMg * weight) / entry.conc;
    }
    function calcAmount(entry, dose, weight) {
    const u = unitOf(entry);
    return DIRECT_UNITS.includes(u) ? null : dose * weight;
    }
    function doseRow(entry, dose, onchange, fixed) {
    const u = UNITS[unitOf(entry)];
    return `
    <div class="detail-row">
    <div>
    ${fixed
    ? '<span class="dose-fixed">' + dose + '</span>'
    : '<input type="number" class="dose-input" value="' + dose + '" step="any" min="0"'
    + ' inputmode="decimal" data-vc-change="' + onchange + '" data-vc-focus="this.select()">'}
    <span class="dose-unit">${u.dose}</span>
    </div>
    ${u.conc
    ? '<span class="detail-value">' + entry.conc + ' <span class="dose-unit">' + u.conc + '</span></span>'
    : ''}
    </div>
    `;
    }
    function resultRow(entry, weight, value) {
    const u = UNITS[unitOf(entry)];
    return `
    <div class="result-row">
    <span class="result-label">${u.resultLabel}</span>
    <div>
    <span class="result-value">${weight > 0 ? value.toFixed(2) : '-'}</span>
    <span class="result-unit">${u.result}</span>
    </div>
    </div>
    `;
    }
    function compactResult(entry, weight, value) {
    const u = UNITS[unitOf(entry)];
    return `
    <div class="compact-result">
    <span class="compact-label">${u.resultLabel}</span>
    <span class="compact-value">${weight > 0 ? value.toFixed(2) : '-'}</span>
    <span class="compact-unit">${u.result}</span>
    </div>
    `;
    }
    function recipeRow(recipe) {
    return `
    <div class="result-row recipe-row">
    <span class="result-label">제조법</span>
    <span class="recipe-value">${escapeHtml(recipe)}</span>
    </div>
    `;
    }
    function renderSingleDetail(drug, idx, weight) {
    const dose = drugDoses[idx] !== undefined ? drugDoses[idx] : drug.dose;
    return doseRow(drug, dose, `updateDose(${idx}, this.value)`, !!drug.fixed)
    + resultRow(drug, weight, calcVolume(drug, dose, weight));
    }
    function renderComboDetail(drug, idx, weight) {
    return drug.items.map((item, i) => {
    const dose = (drugDoses[idx] || [])[i] !== undefined ? drugDoses[idx][i] : item.dose;
    return `
    <div class="combo-item">
    <div class="combo-item-name">
    ${escapeHtml(item.name)}
    ${item.sc ? '<span class="sc-badge">SC</span>' : ''}
    </div>
    ${item.note ? '<div class="combo-item-note">' + escapeHtml(item.note) + '</div>' : ''}
    ${item.recipe ? compactResult(item, weight, calcVolume(item, dose, weight)) : ''}
    ${doseRow(item, dose, `updateComboDose(${idx}, ${i}, this.value)`, !!(drug.fixed || item.fixed))}
    ${item.recipe
    ? recipeRow(item.recipe)
    : resultRow(item, weight, calcVolume(item, dose, weight))}
    </div>
    `;
    }).join('');
    }
    function toggleDrug(idx) {
    if (selectedDrugs.has(idx)) selectedDrugs.delete(idx);
    else selectedDrugs.add(idx);
    renderDrugs(document.getElementById('searchInput').value);
    updateSummaryBar();
    }
    function updateDose(idx, value) {
    drugDoses[idx] = parseFloat(value) || 0;
    renderDrugs(document.getElementById('searchInput').value);
    }
    function updateComboDose(idx, itemIdx, value) {
    if (!Array.isArray(drugDoses[idx])) drugDoses[idx] = drugs[idx].items.map(it => it.dose);
    drugDoses[idx][itemIdx] = parseFloat(value) || 0;
    renderDrugs(document.getElementById('searchInput').value);
    }
    function updateSummaryBar() {
    const bar = document.getElementById('summaryBar');
    document.getElementById('selectedCount').textContent = selectedDrugs.size;
    bar.classList.toggle('visible', selectedDrugs.size > 0);
    }
    function openSummary() {
    const weight = parseFloat(document.getElementById('weightInput').value) || 0;
    const content = document.getElementById('summaryContent');
    let html = `<div style="font-size:13px;color:#718096;margin-bottom:12px;">환자 체중: ${weight} kg</div>`;
    selectedDrugs.forEach(idx => {
    const drug = drugs[idx];
    if (drug.combo) {
    html += `
    <div class="summary-item">
    <div class="summary-drug-name">
    ${escapeHtml(drug.name)}<span class="combo-badge">SET</span>
    </div>
    ${drug.note ? '<div class="summary-detail" style="color:#d69e2e;">' + escapeHtml(drug.note) + '</div>' : ''}
    ${drug.items.map((item, i) => {
    const dose = (drugDoses[idx] || [])[i];
    return summaryBody(item, dose, weight, 'summary-sub');
    }).join('')}
    </div>
    `;
    } else {
    html += `
    <div class="summary-item${drug.sc ? ' sc' : ''}">
    ${summaryBody(drug, drugDoses[idx], weight, '')}
    </div>
    `;
    }
    });
    content.innerHTML = html;
    document.getElementById('modalOverlay').classList.add('visible');
    }
    function summaryBody(entry, dose, weight, wrapClass) {
    const sub = wrapClass === 'summary-sub';
    const d = dose !== undefined ? dose : entry.dose;
    const u = UNITS[unitOf(entry)];
    const volume = calcVolume(entry, d, weight);
    const amount = calcAmount(entry, d, weight);
    const inner = `
    <div class="${sub ? 'summary-sub-name' : 'summary-drug-name'}">
    ${escapeHtml(entry.name)}
    ${entry.sc ? '<span class="sc-badge">SC</span>' : ''}
    </div>
    <div class="summary-detail">
    ${d} ${u.dose}${u.conc ? ' &middot; ' + entry.conc + ' ' + u.conc : ''}
    ${entry.note ? ' &middot; <span style="color:#d69e2e;">' + escapeHtml(entry.note) + '</span>' : ''}
    </div>
    ${entry.recipe
    ? '<div class="summary-recipe">제조법 · <b>' + escapeHtml(entry.recipe) + '</b></div>'
    : ''}
    <div class="summary-dose"${sub && entry.sc ? ' style="color:#c53030;"' : ''}>
    ${weight > 0 ? volume.toFixed(2) : '-'} ${u.result}
    ${amount !== null ? `<span style="font-size:13px;color:#718096;font-weight:500;">
    (${weight > 0 ? amount.toFixed(2) + ' ' + u.amount : '-'})
    </span>` : ''}
    </div>
    `;
    return sub ? `<div class="summary-sub">${inner}</div>` : inner;
    }
    function closeSummary(e) {
    if (!e || e.target === document.getElementById('modalOverlay'))
    document.getElementById('modalOverlay').classList.remove('visible');
    }
    let editingIdx = -1;
    function openSettings() {
    renderSettings();
    document.getElementById('settingsOverlay').classList.add('visible');
    }
    function closeSettings(e) {
    if (!e || e.target === document.getElementById('settingsOverlay'))
    document.getElementById('settingsOverlay').classList.remove('visible');
    }
    function renderSettings() {
    const content = document.getElementById('settingsContent');
    let html = '';
    html += `
    <div class="add-form" id="drugForm">
    <div class="add-form-title" id="formTitle">약물 추가</div>
    <div class="form-row">
    <label>이름</label>
    <input type="text" id="formName" placeholder="약물 / 세트 이름">
    </div>
    <div class="form-row">
    <label>탭</label>
    <select id="formTab">
    <option value="drug">약물</option>
    <option value="anes">마취 및 전처치</option>
    </select>
    </div>
    <div class="form-row">
    <label></label>
    <label class="sc-toggle">
    <input type="checkbox" id="formCombo" data-vc-change="toggleComboForm()">
    세트 (여러 약물 묶음)
    </label>
    </div>
    <div class="form-row">
    <label></label>
    <label class="sc-toggle">
    <input type="checkbox" id="formFixed">
    용량 고정 (카드에서 수정 불가)
    </label>
    </div>
    <div id="singleFields">
    <div class="form-row">
    <label>단위</label>
    <select id="formUnit" data-vc-change="syncUnitLabels()">${unitOptions()}</select>
    </div>
    <div class="form-row">
    <label id="formDoseLabel">mg/kg</label>
    <input type="number" id="formDose" placeholder="0" step="any" inputmode="decimal">
    </div>
    <div class="form-row" id="formConcRow">
    <label id="formConcLabel">mg/mL</label>
    <input type="number" id="formConc" placeholder="0" step="any" inputmode="decimal">
    </div>
    <div class="form-row">
    <label></label>
    <label class="sc-toggle">
    <input type="checkbox" id="formSC">
    SC 약물
    </label>
    </div>
    </div>
    <div id="comboFields" style="display:none;">
    <div class="combo-form-title">세트 구성 약물</div>
    <div id="formItems"></div>
    <button class="btn-add-item" data-vc-click="addFormItem()">+ 약물 추가</button>
    </div>
    <div class="form-row" style="margin-top:8px;">
    <label>메모</label>
    <input type="text" id="formNote" placeholder="(선택사항)">
    </div>
    <div class="form-actions">
    <button class="btn-action btn-cancel" data-vc-click="cancelEdit()">취소</button>
    <button class="btn-action btn-save" data-vc-click="saveDrug()">저장</button>
    </div>
    </div>
    `;
    html += '<div style="font-size:13px;font-weight:600;color:#718096;margin-bottom:8px;">약물 목록</div>';
    drugs.forEach((drug, idx) => {
    const metaOf = e => {
    const u = UNITS[unitOf(e)];
    return e.dose + ' ' + u.dose + (u.conc ? ' / ' + e.conc + ' ' + u.conc : '');
    };
    const meta = drug.combo
    ? drug.items.map(it => escapeHtml(it.name) + ' ' + metaOf(it)).join(' &middot; ')
    : metaOf(drug);
    const badge = (drug.combo ? '<span class="combo-badge">SET</span>' : '')
    + (drug.sc ? '<span class="sc-badge">SC</span>' : '')
    + (tabOf(drug) === 'anes' ? '<span class="tab-tag">마취</span>' : '')
    + (drug.fixed ? '<span class="fixed-badge">고정</span>' : '');
    html += `
    <div class="settings-drug-item">
    <div class="settings-drug-info">
    <div class="settings-drug-name">
    ${escapeHtml(drug.name)}
    ${badge}
    </div>
    <div class="settings-drug-meta">
    ${meta}
    ${drug.note ? ' &middot; ' + escapeHtml(drug.note) : ''}
    </div>
    </div>
    <div class="settings-drug-actions">
    ${idx > 0 ? '<button class="btn-icon btn-up" data-vc-click="moveDrug(' + idx + ',-1)">&uarr;</button>' : ''}
    ${idx < drugs.length - 1 ? '<button class="btn-icon btn-down" data-vc-click="moveDrug(' + idx + ',1)">&darr;</button>' : ''}
    <button class="btn-icon btn-edit" data-vc-click="editDrug(${idx})">&#9998;</button>
    <button class="btn-icon btn-delete" data-vc-click="deleteDrug(${idx})">&#10005;</button>
    </div>
    </div>
    `;
    });
    html += '<button class="btn-reset" data-vc-click="resetDrugs()">기본값 초기화</button>';
    content.innerHTML = html;
    renderFormItems();
    }
    let formItems = [];
    function toggleComboForm() {
    const isCombo = document.getElementById('formCombo').checked;
    document.getElementById('singleFields').style.display = isCombo ? 'none' : '';
    document.getElementById('comboFields').style.display = isCombo ? '' : 'none';
    if (isCombo && formItems.length === 0) addFormItem();
    }
    function unitOptions(selected) {
    return Object.keys(UNITS).map(k =>
    `<option value="${k}"${k === (selected || 'mg') ? ' selected' : ''}>${UNITS[k].dose}</option>`
    ).join('');
    }
    function syncUnitLabels() {
    const u = UNITS[document.getElementById('formUnit').value] || UNITS.mg;
    document.getElementById('formDoseLabel').textContent = u.dose;
    document.getElementById('formConcRow').style.display = u.conc ? '' : 'none';
    if (u.conc) document.getElementById('formConcLabel').textContent = u.conc;
    }
    function syncFormItems() {
    const rows = document.querySelectorAll('#formItems .form-item');
    formItems = Array.from(rows).map(row => ({
    name: row.querySelector('.fi-name').value,
    unit: row.querySelector('.fi-unit').value,
    dose: row.querySelector('.fi-dose').value,
    conc: row.querySelector('.fi-conc').value,
    note: row.querySelector('.fi-note').value,
    recipe: row.querySelector('.fi-recipe').value,
    sc: row.querySelector('.fi-sc').checked,
    }));
    }
    function renderFormItems() {
    const box = document.getElementById('formItems');
    if (!box) return;
    box.innerHTML = formItems.map((item, i) => {
    const u = UNITS[item.unit] || UNITS.mg;
    return `
    <div class="form-item">
    <div class="form-item-head">
    <input type="text" class="fi-name" value="${escapeHtml(item.name ?? '')}" placeholder="약물 이름">
    <button class="btn-icon btn-delete" data-vc-click="removeFormItem(${i})">&#10005;</button>
    </div>
    <div class="form-row">
    <label>단위</label>
    <select class="fi-unit" data-vc-change="onItemUnitChange(${i}, this.value)">${unitOptions(item.unit)}</select>
    </div>
    <div class="form-row">
    <label>${u.dose}</label>
    <input type="number" class="fi-dose" value="${item.dose ?? ''}" placeholder="0" step="any" inputmode="decimal">
    <label style="width:auto;${u.conc ? '' : 'display:none;'}">${u.conc || ''}</label>
    <input type="number" class="fi-conc" value="${item.conc ?? ''}" placeholder="0" step="any"
    inputmode="decimal"${u.conc ? '' : ' style="display:none;"'}>
    </div>
    <div class="form-row">
    <label>메모</label>
    <input type="text" class="fi-note" value="${escapeHtml(item.note ?? '')}" placeholder="(선택사항)">
    </div>
    <div class="form-row">
    <label>제조법</label>
    <input type="text" class="fi-recipe" value="${escapeHtml(item.recipe ?? '')}"
    placeholder="예: 100 mL NS + 약물 2 mL">
    </div>
    <label class="sc-toggle">
    <input type="checkbox" class="fi-sc" ${item.sc ? 'checked' : ''}>
    SC 약물
    </label>
    </div>
    `;
    }).join('');
    }
    function onItemUnitChange(i, unit) {
    syncFormItems();
    formItems[i].unit = unit;
    renderFormItems();
    }
    function addFormItem() {
    syncFormItems();
    formItems.push({ name: '', dose: '', conc: '', unit: 'mg', note: '', recipe: '', sc: false });
    renderFormItems();
    }
    function removeFormItem(i) {
    syncFormItems();
    formItems.splice(i, 1);
    renderFormItems();
    }
    function saveDrug() {
    const name = document.getElementById('formName').value.trim();
    const note = document.getElementById('formNote').value.trim();
    const isCombo = document.getElementById('formCombo').checked;
    if (!name) {
    alert('이름을 입력해주세요.');
    return;
    }
    let drug;
    const tab = document.getElementById('formTab').value === 'anes' ? 'anes' : 'drug';
    const fixed = document.getElementById('formFixed').checked;
    const needsConc = u => !!UNITS[u || 'mg'].conc;
    if (isCombo) {
    syncFormItems();
    const items = formItems.map(it => ({
    name: (it.name || '').trim(),
    dose: parseFloat(it.dose),
    conc: needsConc(it.unit) ? parseFloat(it.conc) : 0,
    unit: it.unit || 'mg',
    sc: !!it.sc,
    note: (it.note || '').trim(),
    recipe: (it.recipe || '').trim(),
    }));
    if (items.length === 0) {
    alert('세트에 약물을 1개 이상 추가해주세요.');
    return;
    }
    if (items.some(it => !it.name || isNaN(it.dose)
    || (needsConc(it.unit) && (isNaN(it.conc) || it.conc === 0)))) {
    alert('세트 구성 약물의 이름과 용량(및 역가)을 모두 입력해주세요.');
    return;
    }
    drug = { name, combo: true, note, items, tab, fixed };
    } else {
    const unit = document.getElementById('formUnit').value || 'mg';
    const dose = parseFloat(document.getElementById('formDose').value);
    const conc = needsConc(unit) ? parseFloat(document.getElementById('formConc').value) : 0;
    const sc = document.getElementById('formSC').checked;
    if (isNaN(dose) || (needsConc(unit) && (isNaN(conc) || conc === 0))) {
    alert('용량(및 역가)을 입력해주세요.');
    return;
    }
    drug = { name, dose, conc, unit, sc, note, tab, fixed };
    }
    if (editingIdx >= 0) {
    drugs[editingIdx] = drug;
    editingIdx = -1;
    } else {
    drugs.push(drug);
    }
    saveDrugs();
    selectedDrugs.clear();
    initDoses();
    formItems = [];
    renderSettings();
    renderDrugs(document.getElementById('searchInput').value);
    updateSummaryBar();
    }
    function cancelEdit() {
    editingIdx = -1;
    formItems = [];
    document.getElementById('formName').value = '';
    document.getElementById('formDose').value = '';
    document.getElementById('formConc').value = '';
    document.getElementById('formNote').value = '';
    document.getElementById('formSC').checked = false;
    document.getElementById('formCombo').checked = false;
    document.getElementById('formUnit').value = 'mg';
    document.getElementById('formTab').value = 'drug';
    document.getElementById('formFixed').checked = false;
    document.getElementById('formTitle').textContent = '약물 추가';
    syncUnitLabels();
    toggleComboForm();
    }
    function editDrug(idx) {
    editingIdx = idx;
    const drug = drugs[idx];
    document.getElementById('formName').value = drug.name;
    document.getElementById('formNote').value = drug.note || '';
    document.getElementById('formCombo').checked = !!drug.combo;
    document.getElementById('formTab').value = tabOf(drug);
    document.getElementById('formFixed').checked = !!drug.fixed;
    if (drug.combo) {
    formItems = drug.items.map(it => ({
    name: it.name, dose: it.dose, conc: it.conc,
    unit: unitOf(it), sc: !!it.sc, note: it.note || '', recipe: it.recipe || '',
    }));
    document.getElementById('formUnit').value = 'mg';
    document.getElementById('formDose').value = '';
    document.getElementById('formConc').value = '';
    document.getElementById('formSC').checked = false;
    } else {
    formItems = [];
    document.getElementById('formUnit').value = unitOf(drug);
    document.getElementById('formDose').value = drug.dose;
    document.getElementById('formConc').value = drug.conc;
    document.getElementById('formSC').checked = !!drug.sc;
    }
    syncUnitLabels();
    toggleComboForm();
    renderFormItems();
    document.getElementById('formTitle').textContent = drug.combo ? '세트 수정' : '약물 수정';
    document.getElementById('drugForm').scrollIntoView({ behavior: 'smooth' });
    }
    function deleteDrug(idx) {
    if (!confirm(drugs[idx].name + ' 삭제할까요?')) return;
    drugs.splice(idx, 1);
    saveDrugs();
    selectedDrugs.clear();
    initDoses();
    editingIdx = -1;
    formItems = [];
    renderSettings();
    renderDrugs(document.getElementById('searchInput').value);
    updateSummaryBar();
    }
    function moveDrug(idx, dir) {
    const target = idx + dir;
    if (target < 0 || target >= drugs.length) return;
    [drugs[idx], drugs[target]] = [drugs[target], drugs[idx]];
    saveDrugs();
    selectedDrugs.clear();
    initDoses();
    editingIdx = -1;
    formItems = [];
    renderSettings();
    renderDrugs(document.getElementById('searchInput').value);
    updateSummaryBar();
    }
    function resetDrugs() {
    if (!confirm('기본 약물 목록으로 초기화할까요?\n직접 추가한 약물은 삭제됩니다.')) return;
    localStorage.removeItem('vet_drugs');
    localStorage.setItem('vet_drugs_version', String(DEFAULTS_VERSION));
    drugs = JSON.parse(JSON.stringify(DEFAULT_DRUGS));
    selectedDrugs.clear();
    initDoses();
    editingIdx = -1;
    formItems = [];
    renderSettings();
    renderDrugs(document.getElementById('searchInput').value);
    updateSummaryBar();
    }
    function resetAll() {
    document.getElementById('weightInput').value = '';
    document.getElementById('searchInput').value = '';
    selectedDrugs.clear();
    initDoses();
    renderDrugs('');
    updateSummaryBar();
    }
    document.getElementById('weightInput').addEventListener('input', () => {
    renderDrugs(document.getElementById('searchInput').value);
    });
    document.getElementById('searchInput').addEventListener('input', (e) => {
    renderDrugs(e.target.value);
    });
    document.getElementById('buildTag').textContent = 'v' + BUILD;
    const incomingWeight = Number(new URLSearchParams(location.hash.slice(1)).get('weight'));
    if (Number.isFinite(incomingWeight) && incomingWeight > 0) {
    document.getElementById('weightInput').value = incomingWeight;
    history.replaceState(null, '', location.pathname + location.search);
    }
    renderDrugs();
    return {backfillDefaults,loadDrugs,saveDrugs,initDoses,escapeHtml,tabOf,switchTab,renderTabs,renderDrugs,matchesFilter,unitOf,calcVolume,calcAmount,doseRow,resultRow,compactResult,recipeRow,renderSingleDetail,renderComboDetail,toggleDrug,updateDose,updateComboDose,updateSummaryBar,openSummary,summaryBody,closeSummary,openSettings,closeSettings,renderSettings,toggleComboForm,unitOptions,syncUnitLabels,syncFormItems,renderFormItems,onItemUnitChange,addFormItem,removeFormItem,saveDrug,cancelEdit,editDrug,deleteDrug,moveDrug,resetDrugs,resetAll};
    };
    const mountCalculator = (frame, storage) => {
    const doc = frame.contentDocument;
    doc.open(); doc.write(calculatorDocument); doc.close();
    const api = startCalculator(doc, frame.contentWindow, storage, {hash:''}, {});
    const invoke = (code, element, event) => {
    if (code === 'event.stopPropagation()') { event.stopPropagation(); return; }
    if (code === 'this.select()') { element.select(); return; }
    const match = code.match(/^(\w+)\((.*)\)$/);
    if (!match || !api[match[1]]) return;
    const args = match[2].trim() ? match[2].split(',').map((part) => {
    const value = part.trim();
    if (value === 'event') return event;
    if (value === 'this.value') return element.value;
    if (/^['"]/.test(value)) return value.slice(1, -1);
    return Number(value);
    }) : [];
    api[match[1]](...args);
    };
    ['click','change','focus'].forEach((type) => doc.addEventListener(type === 'focus' ? 'focusin' : type, (event) => {
    const element = event.target.closest('[data-vc-' + type + ']');
    if (element) invoke(element.getAttribute('data-vc-' + type), element, event);
    }));
    return {setWeight(value) { doc.getElementById('weightInput').value = value; api.renderDrugs(doc.getElementById('searchInput').value); },
    text() { return doc.body.innerText; }};
    };
    const API_ORIGIN = 'https://api-vetsync4.vetu1.com';
    const releasePrefix = () => {
    if (typeof document === 'undefined') return '';
    for (const script of Array.from(document.scripts || [])) {
    try {
    const match = new URL(script.src, location.href).pathname.match(/^(\/_releases\/[^/]+)/);
    if (match) return match[1];
    } catch (_) { /* 다음 스크립트를 확인한다. */ }
    }
    return '';
    };
    const API = API_ORIGIN + releasePrefix() + '/api/v1';
    const FALLBACK_HOSPITAL_ID = '24';
    const DRAW_HOUR = 9;
    const EVENING = [17, 18, 19, 20, 21, 22, 23];
    const NEXT = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
    const ACTIVE = ['PLANNED', 'COMPLETED', 'IN_PROGRESS'];
    const CANCELLED_CELL = ['SKIPPED', 'CANCELLED'];
    const LAB = /혈검|혈액검사|도말|가스|전해질|케톤|\bketones?\b|\bBHB\b|신4|신장\s*4종|간4|간\s*4종|간이혈당|\bCBC\b|\bCRP\b|\bSAA\b|\bfSAA\b|\bSDMA\b|\bTnI\b|\bCPL\b|\bfPL\b|\bFPL\b|\bPCV\b|\bCK\b|\bChem\d*\b|\bgas\b|\blyte\b|\bTBIL\b|\bT\.?bil\b|\bBUN\b|\bCrea\b|\bALT\b|\bALP\b|\bALB\b|\bphos\b|\bTP\s*\/\s*A\w*\b|\bLactate\b|\blac\b|\bglu\b|응고계|\ba?PTT\b|\bNH3\b|\bD-?dimer\b|\bcortisol\b|\bpro-?BNP\b|항체가|혈당|\bBG\b|리브레|\blibre\b/i;
    const NOT_LAB = /혈압|항혈전|고혈압|이뇨|수혈|요배양|요검사|뇨검사|요카|초음파|방사선|조직검사|항감테|내복|아이스팩|음수|배뇨|배변|CRI|스푼|산소|O2\s*supply/i;
    const ELECTROLYTE = /전해질|가스|가전(?!제품)|\bgas\b|\blyte\b/i;
    const HANDLING = /팔|앞다리|뒷다리|후지|전지|경정맥|채혈|지혈|각각|나비침|희석|냉장/;
    const KNOWN = /SAM\s*\d|\bSAM\b|설밤|\bfamo\w*|파모|\bmaro\w*|세레니아|cerenia|\bmero\w*|메로페넴|\bmarbo\w*|마보|\benro\w*|\bcefa\w*|\bcepha\w*|cefotaxime|convenia|\bdalte\w*|\bdatle\w*|tramadol|트라마돌|\btra\s*\d|vit\.?\s?k|비타민k|\bmelo\w*|dexa\w*|덱사|ondansetron|\bondan\w*|온단세트론|파노퀠|브렌다|\bfuza\w*|calcium\s*gluconate|칼슘글루코네이트|칼슘글루콘산|\bfuro\w*|퓨로세마이드|라식스|\bbuto\w*|부토르파놀|부토파놀|carprofen|tranexamic|\bTXA\b|amoxi\w*|clinda\w*|클린다마이신|훌그램|\bgent\w*|\bpds\b|prednisolone|프레드|solu|glyco\w*|호의주|타우린|iron\s*dextran|hydroxocobalamin|cobalamin|G-?csf|\bDPO\b|romiplostim|로미플로스팀|프로롱갈|중탄산나트륨|NaHCO3|\besome\w*|eosmeprazol\w*|omeprazol\w*|오메프라졸|\bchl\w*phenir\w*|클로르페니라민|\bleve\s*\d|levetiracetam|pheno\s*\d|phenobarbital|\bmeto\b/i;
    const HYDROXOCOBALAMIN = /hydro(?:xo)?cobalamin|\bcobalamine?\b|코발라민|\bB12\b|비타민\s*B12/i;
    const LEVETIRACETAM = /\bleve(?:tiracetam)?\b/i;
    const ROUTE = /(?:^|[^a-z])(iv|sc|im)(?![a-z])/i;
    const SKIP = /atropine|아트로핀|metro\s*\d|metronidazol\w*|\bmetro\b|메트로|후라시닐|인슐린|insulin|슐린|glargine|글라진|란투스|lantus|프로진크|\bPZI\b|vetsulin|humulin|휴물린|novolin|노보믹스|노보래피드|mannitol|만니톨|\bNAC\b|acetylcystein\w*|20\s*%\s*(?:dex|glucose)|(?:dextrose|glucose)\s*20\s*%|\bH[HS]S\b|고장성|hypertonic|20\s*%\s*포도당|포도당\s*20\s*%|피하수액|\bPPN\b|\bTPN\b/i;
    const PROC = /medetomidine|dexmed|midazolam|\bmida\b|미다졸람|local\s*injection|펫소좀|propofol|alfaxa|ketamine|zoletil|xylazine|럼푼|마취|vincristine|vinblastine|doxorubicin|cyclophosphamide|carboplatin|cisplatin|lomustine|chlorambucil|cytarabine|asparaginase|mitoxantrone|toceranib|빈크리스틴|독소루비신|항암/i;
    const NONAME = /^(추가\s*)?(스테로이드약?|이뇨제|식욕촉진제|식촉제?|심장약|추가약|입원약\s*\d*|항혈전제|안정제|진정제|내복약|po제|간보호제|인흡착제|처방약|기타약|안약|영양제|항생제|진통제|소염제|항히스타민제|위장약|변비약|식후약|아침약|저녁약|\d+번약(\s*\+\s*\d+번약)*|퇴원약)(\s*PO)?$/i;
    const ORAL = /\bpo\b|po제|내복|경구|\d\s*[Tt]\b|\btab\b|캡슐|\bcap\b|시럽|스멕타|레나메진|인흡착제|간보호제|안정제|가바|갑상선약|알약|비오플|봉지|\d\s*알\b|\d\s*정\b|아조딜/i;
    const EYE = /양안|우안|좌안|점안|안약|리포직|포비돈|^V\d|^T\d|\bG\d\b/i;
    const NOTINJ = /드레싱|소독|사진|방사선|초음파|혈검|혈액검사|혈당|체중|체온|심박|호흡|혈압|구토|배변|배뇨|식이|산소|음수|물그릇|핫팩|자세|산책|라인|배액|세정|점이액|교체|측정|확인|보정|면회|목욕|미용|밴드|붕대|카테터|수혈|튜브|네뷸|가습|강급|급여|스푼|연고|스프레이|허니|술부|귀\s?세정|cryo|속도|변경|기입|흉방|요배양|검사|\bCRP\b/i;
    const CRI = /\bcri\b|\/\s*(?:hr|h|kr)\b|시간당|\d+\s*시간|for\s*\d+\s*(?:hours?|hrs?|h)\b/i;
    const COND = /필요시|prn|경우\s*x|없을\s*경우|이면|이하시|이상시|시\s*연결|시\s*중단|보류/i;
    const FLUID_ORDER = /^\s*(?:H\s*\/\s*S|HS|FLK|(?:0\.\d+%?\s*)?N\s*\/\s*S|0\.45\s*NaCl)\b/i;
    const ROUTINE = [17, 21, 1, 9];
    const ROUTINE_BY_FREQUENCY = { BID: [21, 9], TID: [17, 1, 9] };
    const U0 = '\u0001', U1 = '\u0002';
    const E0 = '\u0003', E1 = '\u0004';
    const O0 = '\u0005', O1 = '\u0006';
    const X0 = '\u0007', X1 = '\u0008';
    const G0 = '\u0009', G1 = '\u000B';
    const A0 = '\uE000', A1 = '\uE001';
    const D0 = '\uE002', D1 = '\uE003';
    const B0 = '\uE004', B1 = '\uE005';
    const M0 = '\uE006', M1 = '\uE007', S0 = '\uE008', S1 = '\uE009';
    const Q0 = '\uE00C', Q1 = '\uE00D';
    const P0 = '\uE00E', P1 = '\uE00F';
    const INJ_BASELINE = 'vetsync-injection-baseline-v3:';
    const pad = (n) => String(n).padStart(2, '0');
    const ymd = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
    const shift = (date, n) => {
    const d = new Date(date + 'T00:00:00+09:00');
    d.setDate(d.getDate() + n);
    return ymd(d);
    };
    const FLK = {
    fentanylRate: 0.002, fentanylConc: 0.05,
    lidocaineRate: 1.5, lidocaineConc: 20,
    ketamineRate: 0.15, ketamineConc: 50,
    loadingDose: 0.002, loadingConc: 0.05,
    };
    const flkValues = (weight, bag, rate, includeLoading = true, ampules = 1, maxBag = ampules > 1 ? 150 : 100, species = 'DOG') => {
    const duration = bag / rate;
    const fentanyl = FLK.fentanylRate * weight * duration / FLK.fentanylConc;
    const loading = includeLoading ? FLK.loadingDose * weight / FLK.loadingConc : 0;
    const lidocaine = species === 'CAT' ? 0 : FLK.lidocaineRate * weight * duration / FLK.lidocaineConc;
    const ketamine = FLK.ketamineRate * weight * duration / FLK.ketamineConc;
    const total = fentanyl + lidocaine + ketamine;
    const ns = bag - total;
    const checks = {
    rate: rate >= 1 && Math.abs(rate * 2 - Math.round(rate * 2)) < 1e-9,
    bag: [100, 150].includes(maxBag) && Number.isInteger(bag) && bag > 0 && bag <= maxBag,
    fentanyl: Number.isInteger(ampules) && ampules >= 1 && fentanyl + loading < 10 * ampules,
    fit: total <= bag,
    ns: ns >= 0,
    };
    return { weight, rate, bag, ampules, maxBag, species, duration, fentanyl, loading, fentanylTotal: fentanyl + loading,
    lidocaine, ketamine, total, ns, checks, valid: Object.values(checks).every(Boolean) };
    };
    const calculateFlk = (weight, includeLoading = true, ampules = 1, selectedRate = null, maxBag = ampules > 1 ? 150 : 100, species = 'DOG') => {
    const value = Number(weight);
    const loading = includeLoading ? 0.04 * value : 0;
    if (!Number.isFinite(value) || !(value > 0) || !Number.isInteger(ampules) || ampules < 1 || loading >= ampules * 10 || ![100, 150].includes(maxBag) || !['DOG', 'CAT'].includes(species)) return null;
    const rateFloor = Math.max(1, 0.118 * value, 0.04 * value / (ampules * 10 - loading));
    let minimumRate = Math.ceil(rateFloor * 2) / 2;
    if (!flkValues(value, 1, minimumRate, includeLoading, ampules, maxBag, species).valid) minimumRate += 0.5;
    const atRate = (rate) => {
    for (let bag = maxBag; bag >= 1; bag -= 1) {
    const result = flkValues(value, bag, rate, includeLoading, ampules, maxBag, species);
    if (result.valid) return result;
    }
    return null;
    };
    const minimum = atRate(minimumRate);
    if (!minimum) return null;
    const ampuleDuration = (ampules * 10 - loading) / (FLK.fentanylRate * value / FLK.fentanylConc);
    const maximumRate = Math.max(minimumRate, Math.floor((maxBag + 1) / ampuleDuration * 2 + 1e-10) / 2);
    const rate = selectedRate === null ? minimumRate : Number(selectedRate);
    if (!Number.isFinite(rate) || rate < minimumRate || rate > maximumRate || !Number.isInteger(rate * 2)) return null;
    const result = rate === minimumRate ? minimum : atRate(rate);
    if (!result) return null;
    const nextBagFitsAmpules = flkValues(value, result.bag + 1, rate, includeLoading, ampules, maxBag, species).checks.fentanyl;
    return rate === minimumRate || !nextBagFitsAmpules ? { ...result, minimumRate, maximumRate } : null;
    };
    const currentHospitalId = () => {
    try {
    const context = JSON.parse(localStorage.getItem('hospital-context') || 'null');
    if (context?.state?.hospitalId) return String(context.state.hospitalId);
    const auth = JSON.parse(localStorage.getItem('auth-storage') || 'null');
    const active = (auth?.state?.memberships || []).filter((membership) => membership.status === 'ACTIVE');
    if (active.length === 1 && active[0].hospitalId) return String(active[0].hospitalId);
    } catch (_) { /* 이전 저장 형식이면 기존 병원 번호를 사용한다. */ }
    return FALLBACK_HOSPITAL_ID;
    };
    const headers = () => {
    const raw = localStorage.getItem('auth-storage');
    if (!raw) throw new Error('로그인이 안 되어 있습니다.');
    const accessToken = JSON.parse(raw)?.state?.accessToken;
    if (!accessToken) throw new Error('로그인 정보가 없습니다. VetSync를 새로고침해 주세요.');
    return { Authorization: 'Bearer ' + accessToken, 'X-Hospital-Id': currentHospitalId() };
    };
    const get = async (path) => {
    const r = await fetch(API + path, { headers: headers() });
    if (r.status === 401) throw new Error('접속이 만료됐습니다. 새로고침하고 다시 눌러주세요.');
    if (r.status === 403) throw new Error('병원 접근 오류(403). VetSync를 새로고침한 뒤 다시 눌러주세요.');
    if (!r.ok) throw new Error('서버 응답 ' + r.status);
    return r.json();
    };
    const cache = {};
    const collect = async (date, force = false) => {
    if (!force && cache[date]) return cache[date];
    const list = await get('/charts?date=' + date);
    const details = await Promise.all(list.items.map((c) => get('/charts/' + c.chartId)));
    return (cache[date] = { charts: list.items, details });
    };
    const rowsOf = (d) => (d.sections || []).flatMap((s) => s.rows || []);
    const treatRows = (d) => (d.sections || []).filter((s) => s.section === 'TREATMENT').flatMap((s) => s.rows || []);
    const isLabAtDraw = (row) => {
    const name = (row.displayName || '').trim();
    if (/바로\s*박\s*체크|바로박|barovac|hemovac/i.test(name)) return false;
    if (/^(?:BG|혈당)\s*(?:[<>≤≥]|\d+\s*(?:이상|이하))/i.test(name)) return false;
    return (LAB.test(name) || /혈액형\s*검사|^채혈\s*[:：]/.test(name)) && (/혈검|혈액검사/.test(name) || !NOT_LAB.test(name)) &&
    (row.cells || []).some((cell) => cell.hourSlot === DRAW_HOUR && ACTIVE.includes(cell.status));
    };
    const admitted = (chart, detail, date, hour) => {
    if (!chart.discharged) return true;
    if (!detail.dischargedAt) return false;
    return new Date(detail.dischargedAt) > new Date(date + 'T' + pad(hour) + ':00:00+09:00');
    };
    const latestTemp = (detail) => {
    const c = rowsOf(detail)
    .filter((r) => r.measurementRole === 'TEMPERATURE' || r.displayName === '체온')
    .flatMap((r) => r.cells || [])
    .map((x) => ({ h: x.hourSlot, v: (x.resultSlots || []).map((s) => s.value).filter(Boolean).join('/') }))
    .filter((x) => x.v)
    .sort((a, b) => a.h - b.h);
    return c.length ? c[c.length - 1] : null;
    };
    const weightValue = (value) => {
    if (value === null || value === undefined || value === '') return '';
    if (typeof value === 'object') {
    return weightValue(value.value ?? value.kg ?? value.weight ?? value.amount);
    }
    const match = String(value).trim().replace(',', '.').match(/^(\d+(?:\.\d+)?|\.\d+)\s*(kg|kgs|킬로|킬로그램|g|그램)?$/i);
    if (!match) return '';
    const kg = Number(match[1]) / (/^(g|그램)$/i.test(match[2] || '') ? 1000 : 1);
    return Number.isFinite(kg) && kg > 0 ? String(kg) + ' kg' : '';
    };
    const latestWeight = (detail, chart) => {
    const measured = rowsOf(detail)
    .filter((r) => /WEIGHT/i.test(r.measurementRole || '') || /^(체중|몸무게|weight)/i.test(r.displayName || ''))
    .flatMap((r) => (r.cells || []).map((cell) => ({
    hour: Number(cell.hourSlot) || 0,
    value: (cell.resultSlots || []).map((slot) => weightValue(slot.value)).find(Boolean) || '',
    })))
    .filter((entry) => entry.value)
    .sort((a, b) => a.hour - b.hour);
    if (measured.length) return measured[measured.length - 1].value;
    const candidates = [
    detail.latestWeight, detail.latestWeightKg, detail.weight, detail.weightKg,
    chart.patient.latestWeight, chart.patient.latestWeightKg, chart.patient.weight, chart.patient.weightKg,
    ];
    return candidates.map(weightValue).find(Boolean) || '- kg';
    };
    const yesterdayWeights = async (date, patientIds) => {
    const wanted = new Set(patientIds);
    if (!wanted.size) return new Map();
    const previousDate = shift(date, -1);
    let charts, details;
    if (cache[previousDate]) {
    const cached = cache[previousDate];
    const indices = cached.charts.map((chart, i) => wanted.has(String(chart.patient.patientId)) ? i : -1)
    .filter((i) => i >= 0);
    charts = indices.map((i) => cached.charts[i]);
    details = indices.map((i) => cached.details[i]);
    } else {
    const list = await get('/charts?date=' + previousDate);
    charts = list.items.filter((chart) => wanted.has(String(chart.patient.patientId)));
    details = await Promise.all(charts.map((chart) => get('/charts/' + chart.chartId)));
    }
    const weights = new Map();
    charts.forEach((chart, i) => {
    const weight = latestWeight(details[i], chart);
    if (weight !== '- kg') weights.set(String(chart.patient.patientId), weight);
    });
    return weights;
    };
    const flkPatients = async (date) => {
    const { charts, details } = await collect(date);
    const active = charts.map((chart, i) => ({ chart, detail: details[i] }))
    .filter(({ chart, detail }) => admitted(chart, detail, date, new Date().getHours()));
    const missing = active.filter(({ chart, detail }) => latestWeight(detail, chart) === '- kg')
    .map(({ chart }) => String(chart.patient.patientId));
    const previous = await yesterdayWeights(date, missing);
    return active.map(({ chart, detail }) => ({
    pid: String(chart.patient.patientId),
    name: chart.patient.name,
    code: chart.patient.hospitalPatientCode,
    species: chart.patient.species,
    breed: breedOf(chart.patient),
    cage: chart.cageLabel || '미지정',
    weight: latestWeight(detail, chart) === '- kg' ? (previous.get(String(chart.patient.patientId)) || '') : latestWeight(detail, chart),
    })).sort((a, b) => compareText(a.name, b.name));
    };
    const noteOf = (row) => {
    const notes = [];
    if (row.instructionText) notes.push(row.instructionText.trim());
    const parts = String(row.displayName || '').replace(/^\s*채혈\s*[:：]\s*/, '').split(/[,/()[\]{}]|\s[-–—]\s/).map((s) => s.trim()).filter(Boolean);
    notes.push(...parts.filter((p) => HANDLING.test(p)));
    (row.cells || [])
    .filter((cell) => cell.hourSlot === DRAW_HOUR)
    .flatMap((cell) => [...(cell.resultSlots || []), { value: cell.cautionText }])
    .map((slot) => typeof slot.value === 'string' ? slot.value.trim() : '')
    .filter(Boolean)
    .forEach((value) => notes.push(value));
    return [...new Set(notes)].join(', ');
    };
    const labNameOf = (row) => {
    const raw = String(row.displayName || '').replace(/^\s*채혈\s*[:：]\s*/, '');
    const kept = raw.split(/\s*(?:\/|\s[-–—]\s)\s*/)
    .map((part) => part.trim()).filter((part) => part && !(HANDLING.test(part) && !LAB.test(part))).join(' / ')
    .replace(/\bTP \/ (?=alb)/ig, 'TP/');
    return kept || raw.trim();
    };
    const breedOf = (patient = {}) => {
    const breed = patient.breedName || patient.breedLabel || patient.breedDisplayName ||
    patient.speciesBreed || patient.breed;
    if (breed && typeof breed === 'object') {
    return breed.name || breed.label || breed.displayName || '품종 미상';
    }
    return breed || '품종 미상';
    };
    const patientTitle = (name, code, breed, weight = '') => {
    const patientCode = code ? (String(code).startsWith('#') ? String(code) : '#' + code) : '';
    const info = [weight, patientCode, breed].filter(Boolean).join(' · ');
    return name + (info ? ' (' + info + ')' : '');
    };
    const unextendedBloodRows = (charts, details, nextCharts, date) => {
    const extended = new Set(nextCharts.filter((chart) => !chart.discharged)
    .map((chart) => String(chart.patient.patientId)));
    return charts.flatMap((chart, i) => {
    if (!admitted(chart, details[i], date, 18) || extended.has(String(chart.patient.patientId))) return [];
    const species = { DOG: '강아지', CAT: '고양이' }[chart.patient.species] || chart.patient.species;
    return [{
    title: patientTitle(chart.patient.name, chart.patient.hospitalPatientCode, breedOf(chart.patient)),
    cage: species + ' · ' + (chart.cageLabel || '미지정'),
    sortName: chart.patient.name,
    sortCage: chart.cageLabel || '미지정',
    body: ['연장되지 않음'],
    note: '',
    }];
    });
    };
    async function bloodwork(date) {
    const afterSix = new Date().getHours() >= 18;
    const targetDate = afterSix ? shift(date, 1) : date;
    const { charts, details } = await collect(targetDate);
    const rows = [];
    let needPrev = false;
    charts.forEach((chart, i) => {
    const detail = details[i];
    if (!admitted(chart, detail, targetDate, DRAW_HOUR)) return;
    const labs = rowsOf(detail).filter(isLabAtDraw);
    if (!labs.length) return;
    const hasE = labs.some((r) => ELECTROLYTE.test(r.displayName));
    const temp = hasE ? latestTemp(detail) : null;
    if (hasE && !temp) needPrev = true;
    const species = { DOG: '강아지', CAT: '고양이' }[chart.patient.species] || chart.patient.species;
    rows.push({
    title: patientTitle(chart.patient.name, chart.patient.hospitalPatientCode, breedOf(chart.patient)),
    cage: species + ' · ' + (chart.cageLabel || '미지정'),
    sortName: chart.patient.name,
    sortCage: chart.cageLabel || '미지정',
    body: [labs.map(labNameOf).filter(Boolean).join(' / ')],
    note: [labs.map(noteOf).filter(Boolean).join(' / '), temp ? '체온 ' + temp.v : ''].filter(Boolean).join(' / '),
    pid: chart.patient.patientId,
    needTemp: hasE && !temp,
    });
    });
    if (needPrev) {
    const prev = await collect(shift(targetDate, -1));
    rows.forEach((row) => {
    if (!row.needTemp) return;
    const i = prev.charts.findIndex((c) => c.patient.patientId === row.pid);
    if (i < 0) return;
    const t = latestTemp(prev.details[i]);
    if (t) row.note = [row.note, '체온 ' + t.v + ' (전날)'].filter(Boolean).join(' / ');
    });
    }
    const sections = [{
    heading: targetDate + ' 오전 9시 채혈' + (afterSix ? ' · 다음날 차트 기준' : ''),
    groups: rows,
    }];
    if (afterSix) {
    const current = await collect(date);
    const pending = unextendedBloodRows(current.charts, current.details, charts, date);
    if (pending.length) sections.push({ heading: '연장되지 않음', warn: true, groups: pending });
    }
    return sections;
    }
    const isInjection = (name) => {
    const n = (name || '').trim();
    if (!n || NONAME.test(n)) return false;
    if (/\bnebul(?:izer|ization)?\b|네뷸|네불/i.test(n)) return false;
    if (FLUID_ORDER.test(n)) return false;
    if (SKIP.test(n) || PROC.test(n) || CRI.test(n) || EYE.test(n) || NOTINJ.test(n) || ORAL.test(n)) return false;
    if (/\b(?:metoclopramide|mereopenem)\b/i.test(n)) return true;
    return ROUTE.test(n) || KNOWN.test(n) || HYDROXOCOBALAMIN.test(n) || LEVETIRACETAM.test(n) || /vitamin\s*k|\bamikacin\b|아미카신|세포탁심|메토클로프라미드|메토클로프라마이드|메토/i.test(n);
    };
    const frequencyFrom = (text) => {
    const value = String(text || '').replace(/\b([sbtq])\.i\.d\.?/ig, '$1id');
    const named = value.match(/\b(sid|bid|tid|qid)\b/i);
    if (named) return named[1].toUpperCase();
    const interval = value.match(/\bq\s*(6|8|12|24)\s*h\b/i);
    if (interval) return ({ 6: 'QID', 8: 'TID', 12: 'BID', 24: 'SID' })[interval[1]];
    const korean = value.match(/(?:하루|1일)\s*(1|2|3|4)\s*회/);
    return korean ? ({ 1: 'SID', 2: 'BID', 3: 'TID', 4: 'QID' })[korean[1]] : '';
    };
    function parseDrug(name) {
    let s = (name || '').trim();
    s = s.replace(/micrograms?\b|[µμ]g\b|㎍/ig, 'ug').replace(/(\d(?:\.\d+)?)\s*mp\b/ig, '$1mpk').replace(/units?\s*\/\s*kg\b/ig, 'U/kg');
    s = s.replace(/(\d\s*(?:mg|ug|mcg|ml|iu|u)\s*\/\s*)k\b/ig, '$1kg').replace(/(\/\s*kg)\s*\/\s*day\b/ig, '$1');
    const notes = [];
    const frequency = frequencyFrom(s);
    s = s.replace(/\b(?:s\.?i\.?d|b\.?i\.?d|t\.?i\.?d|q\.?i\.?d)\b\.?|\bq\s*(?:6|8|12|24)\s*h\b|(?:하루|1일)\s*[1-4]\s*회/ig, ' ').replace(/\(\s*\)/g, ' ');
    s = s.replace(/^(sam|famo)(?=\d)/i, '$1 ');
    s = s.replace(/\bprn\b/ig, ' ');
    s = s.replace(/(^|[\s,;()[\]{}])\d+(?:\.\d+)?\s*:\s*\d+(?:\.\d+)?\s*(?:배\s*)?희석(?=$|[\s,;()[\]{}])/ig, '$1')
    .replace(/(^|[\s,;()[\]{}])\d+(?:\.\d+)?\s*배\s*희석(?=$|[\s,;()[\]{}])/ig, '$1');
    s = s.replace(/(\d+(?:\.\d+)?\s*\S*)\s*(?:->|→)\s*(\d)/g, '$2').replace(/\(\s*(\d+(?:\.\d+)?)\s*\)/g, ' $1 ');
    const pull = (re) => {
    const m = s.match(re);
    if (m) { notes.push(m[0].replace(/[()]/g, '').trim()); s = s.replace(re, ' '); }
    };
    pull(/^[^,/]*?\d+\s*(?:이상|이하)\s*시\s+(?=\S)/); pull(/^처치\s*전\s+(?=\S)/);
    pull(/\(([^)]*)\)/); pull(/\bfor\s+\d+\s*m(?:in)?\b/i); pull(/\b\d+\s*min\b/i); pull(/\d+\s*분(?:\s*(?:이상|동안|에\s*걸쳐))?/);
    pull(/\bbolus\b/i); pull(/천천히|\bslow(?:ly)?\b/i); pull(/\bsid\b|\bbid\b|\btid\b|\bqid\b|\bq\d+h\b/i);
    let route = '';
    const r = s.match(ROUTE);
    if (r) { route = r[1].toUpperCase(); s = s.replace(ROUTE, ' '); }
    let dose = '';
    const d = s.match(/(\d+(?:\.\d+)?|\.\d+)\s*(mpk|gpk|mg\s*\/\s*kg|mg\s*\/\s*dog|mg\s*\/\s*cat|ml\s*\/\s*kg|ug\s*\/\s*kg|mcg\s*\/\s*kg|ug\s*\/\s*cat|mcg\s*\/\s*cat|IU\s*\/\s*kg|U\s*\/\s*kg|units?|칸|ml|mg|cc|amp)\b/i);
    if (d) { dose = d[0].replace(/\s+/g, ''); s = s.replace(d[0], ' '); }
    else {
    const b = s.match(/(?:^|\s)(\d+(?:\.\d+)?|\.\d+)(?=\s|$)/);
    if (b) { dose = b[1]; s = s.replace(b[0], ' '); }
    }
    const drug = s.replace(/\s+/g, ' ').trim().replace(/[,\-]+$/, '');
    return { drug, dose, route, frequency, note: notes.filter(Boolean).join(', ') };
    }
    const doseFromInstruction = (text) => {
    const value = String(text || '').trim();
    if (!value) return '';
    const parsed = parseDrug(value).dose;
    if (/(?:mpk|gpk|mg\/kg|mg\/dog|mg\/cat|ml\/kg|ug\/kg|mcg\/kg|ug\/cat|mcg\/cat|iu\/kg|u\/kg|ml|mg|cc|amp)$/i.test(parsed)) return parsed;
    const bare = value.match(/^(?:복용약|dose|용량)?\s*[:：]?\s*\(?((?:\d+(?:\.\d+)?|\.\d+))\)?$/i);
    return bare ? bare[1] : '';
    };
    const dilutionFrom = (text) => {
    const value = String(text || '').toLowerCase();
    const ratio = value.match(/(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)\s*(?:배\s*)?희석(?=$|[\s,;()[\]{}])/i);
    if (ratio) {
    const before = value[ratio.index - 1] || '';
    const drug = Number(ratio[1]);
    const ns = Number(ratio[2]);
    const factor = drug > 0 ? (drug + ns) / drug : Infinity;
    const valid = (!before || /[\s,;()[\]{}]/.test(before)) && drug > 0 && ns >= 0 && factor > 1 && factor <= 3;
    return {
    label: ratio[1] + ':' + ratio[2] + ' 희석', nsRatio: drug > 0 ? ns / drug : 0,
    valid, warning: valid ? '' : '희석 확인 필요',
    };
    }
    const times = value.match(/(\d+(?:\.\d+)?)\s*배\s*희석(?=$|[\s,;()[\]{}])/i);
    if (times) {
    const before = value[times.index - 1] || '';
    const factor = Number(times[1]);
    const valid = (!before || /[\s,;()[\]{}]/.test(before)) && factor > 1 && factor <= 3;
    return {
    label: times[1] + '배 희석', nsRatio: factor > 0 ? factor - 1 : 0,
    valid, warning: valid ? '' : '희석 확인 필요',
    };
    }
    return null;
    };
    const normalizedDose = (dose) => {
    let value = String(dose || '').toLowerCase().replace(/\s/g, '').replace('mg/kg', 'mpk').replace(/(?:units?|iu)\/kg$/, 'u/kg').replace(/^\./, '0.');
    if (/^\d+(?:\.\d+)?$/.test(value)) value += 'mpk';
    return value;
    };
    const mergeDirective = (value) => String(value || '').toLowerCase()
    .replace(/\b(?:s\.?i\.?d|b\.?i\.?d|t\.?i\.?d|q\.?i\.?d)\b\.?|\bq\s*(?:6|8|12|24)\s*h\b|(?:하루|1일)\s*[1-4]\s*회/ig, '')
    .replace(/[\s,()[\]]+/g, '');
    const splitDrugs = (name) => {
    if (!name.includes(',') && !/\s+\/\s+/.test(name)) return [name];
    const parts = name.split(/,\s*|\s+\/\s+/).map((s) => s.trim()).filter(Boolean);
    return parts.length > 1 && parts.every((p) => ROUTE.test(p) || KNOWN.test(p) || HYDROXOCOBALAMIN.test(p) || LEVETIRACETAM.test(p)) ? parts : [name];
    };
    function pickInj(chart, detail, date, hours, tag, includeCancelled = true, selectedWeight = '') {
    const out = [];
    const weight = selectedWeight || latestWeight(detail, chart);
    treatRows(detail).forEach((row) => {
    const name = (row.displayName || '').trim();
    if (!isInjection(name)) return;
    const parts = splitDrugs(name);
    const rowFrequency = frequencyFrom(name + ' ' + (row.instructionText || ''));
    (row.cells || []).forEach((cell) => {
    const isCancelled = CANCELLED_CELL.includes(cell.status);
    if (!hours.includes(cell.hourSlot) || (!ACTIVE.includes(cell.status) && !isCancelled)) return;
    if (isCancelled && !includeCancelled) return;
    if (!admitted(chart, detail, date, cell.hourSlot)) return;
    parts.forEach((p, i) => {
    const parsed = parseDrug(p);
    const instructionDose = doseFromInstruction(row.instructionText);
    const instruction = String(row.instructionText || '').replace(/\bprn\b/ig, ' ').replace(/\s+/g, ' ').trim();
    const dilution = dilutionFrom(name + ' ' + (row.instructionText || ''));
    const inferredRoute = parsed.route || (/^(?:melo(?:xicam)?|pds|prednisolone|프레드니솔론)$/i.test(parsed.drug) ? 'SC' : '');
    const doseConflict = !!(parsed.dose && instructionDose && normalizedDose(parsed.dose) !== normalizedDose(instructionDose));
    out.push({
    pid: String(chart.patient.patientId), patient: chart.patient.name, code: chart.patient.hospitalPatientCode,
    breed: breedOf(chart.patient), weight,
    cage: chart.cageLabel || '미지정', tag, hour: cell.hourSlot,
    order: (tag === '내일' ? 100 : 0) + cell.hourSlot,
    cancelled: isCancelled,
    key: name + '#' + i, raw: name, instruction, conditional: COND.test(name + ' ' + (row.instructionText || '')), ...parsed, route: inferredRoute,
    dose: parsed.dose || instructionDose, doseConflict,
    frequency: parsed.frequency || rowFrequency, dilution,
    });
    });
    });
    });
    return out;
    }
    const normDrug = (s) => String(s || '').toLowerCase().replace(/[\s,._-]+/g, '');
    const timeKey = (t) => t.tag + '|' + t.hour;
    const timeStateKey = (t) => timeKey(t) + '|' + (t.cancelled ? 'cancelled' : 'active');
    const frequencyOf = (item, time) => {
    if (time && time.frequency) return time.frequency;
    if (item && item.frequency) return item.frequency;
    const written = frequencyFrom(String(item && item.note || '') + ' ' + String(item && item.instruction || ''));
    if (written) return written;
    const count = new Set((item && item.times || []).map(timeKey)).size;
    return ({ 1: 'SID', 2: 'BID', 3: 'TID', 4: 'QID' })[count] || '';
    };
    const timeLabel = (t, item) => {
    const label = (t.tag === '내일' ? '내일 ' : '') + t.hour + '시';
    const frequency = frequencyOf(item, t);
    if (frequency === 'SID') return label;
    const expected = ROUTINE_BY_FREQUENCY[frequency] || ROUTINE;
    return expected.includes(t.hour) ? label : U0 + label + U1;
    };
    const orange = (s) => O0 + s + O1;
    const cancelled = (s) => X0 + s + X1;
    const volumeText = (n) => n >= 0.01 ? n.toFixed(2) : n.toPrecision(2);
    const addedLabel = () => A0 + '추가' + A1;
    const deletedLabel = () => D0 + '삭제' + D1;
    const plainTimeLabel = (t) => (t.tag === '내일' ? '내일 ' : '') + t.hour + '시';
    const keyTime = (key) => {
    const [tag, hour] = String(key).split('|');
    return { tag, hour: Number(hour), order: (tag === '내일' ? 100 : 0) + Number(hour) };
    };
    const keyTimesText = (keys) => [...keys].map(keyTime).sort((a, b) => a.order - b.order).map(plainTimeLabel).join('·');
    const selectionList = (selected) => Array.isArray(selected) ? selected : (selected ? [selected] : []);
    const inSelection = (selected, time) => {
    const list = selectionList(selected);
    return !list.length || list.includes(timeKey(time));
    };
    const weightNumber = (weight) => String(weight || '').replace(/\s*kg$/i, '');
    const realWeight = (weight) => /^\d+(?:\.\d+)?\s*kg$/i.test(String(weight || ''));
    const itemDiffParts = (prev, item, withWeight = false) => {
    const parts = [];
    if (withWeight && realWeight(prev.patientWeight) && realWeight(item.patientWeight) && prev.patientWeight !== item.patientWeight) {
    parts.push('체중 ' + weightNumber(prev.patientWeight) + '→' + item.patientWeight);
    }
    if ((prev.dose || '') !== (item.dose || '')) parts.push('용량 ' + (prev.dose || '미기재') + '→' + (item.dose || '미기재'));
    const before = prev.calculation?.text || '', after = item.calculation?.text || '';
    if (before !== after && (before || after)) parts.push((before || '계산 없음') + '→' + (after || '계산 없음'));
    if ((prev.route || '') !== (item.route || '')) parts.push('경로 ' + (prev.route || '미기재') + '→' + (item.route || '미기재'));
    if ((prev.dilution?.label || '') !== (item.dilution?.label || '')) {
    parts.push('희석 ' + (prev.dilution?.label || '없음') + '→' + (item.dilution?.label || '없음'));
    }
    if ((prev.note || '') !== (item.note || '') || (prev.instruction || '') !== (item.instruction || '')) parts.push('지시 변경');
    return parts;
    };
    const timeDiffParts = (prev, item) => {
    const oldBy = new Map(prev.times.map((t) => [timeKey(t), t]));
    const nowBy = new Map(item.times.map((t) => [timeKey(t), t]));
    const pick = (list) => list.sort((a, b) => a.order - b.order).map(plainTimeLabel).join('·');
    const added = item.times.filter((t) => !t.cancelled && !oldBy.has(timeKey(t)));
    const resumed = item.times.filter((t) => !t.cancelled && oldBy.get(timeKey(t))?.cancelled);
    const skipped = item.times.filter((t) => t.cancelled && !oldBy.get(timeKey(t))?.cancelled);
    const gone = prev.times.filter((t) => !t.cancelled && !nowBy.has(timeKey(t)));
    return [
    added.length ? pick(added) + ' 추가' : '',
    resumed.length ? pick(resumed) + ' 재개' : '',
    skipped.length ? pick(skipped) + ' 제외' : '',
    gone.length ? pick(gone) + ' 빠짐' : '',
    ].filter(Boolean);
    };
    const TAG_ORDER = ['체중 변경', '주사제 추가'];
    const orderTags = (tags) => {
    const list = [...new Set(tags)].filter(Boolean);
    return [...TAG_ORDER.filter((tag) => list.includes(tag)), ...list.filter((tag) => !TAG_ORDER.includes(tag))];
    };
    const changeTag = (prev, item, ignoreTomorrow = false) => {
    if (itemDiffParts(prev, item).some((part) => /^(?:용량|경로|희석|지시)/.test(part))) return item.drug;
    const today = (x) => ({ ...x, times: x.times.filter((t) => !ignoreTomorrow || t.tag !== '내일') });
    return timeDiffParts(today(prev), today(item)).length ? item.drug : '';
    };
    const excluded = (times) => G0 + '제외: ' + times.map(plainTimeLabel).join(', ') + G1;
    const excludedCancelled = (times) => G0 + cancelled('제외: ' + times.map(plainTimeLabel).join(', ')) + G1;
    const orderedTimeText = (times, item) => [...times].sort((a, b) => a.order - b.order)
    .map((t) => t.cancelled ? excluded([t]) : timeLabel(t, item)).join(', ');
    const routeLabel = (route) => /^(SC|IM)$/.test(route) ? U0 + route + U1 : route;
    const MAN0 = '\uE020', MAN1 = '\uE021';
    const manualEntries = new Map();
    const manualPatientWeights = new Map();
    const manualKey = (pid, drug) => pid + ':' + normDrug(drug);
    const readManual = (pid, drug) => manualEntries.get(manualKey(pid, drug)) || {};
    const concentrationKey = 'vetsync-drug-concentrations-v1';
    let savedConcentrations = {};
    try {
    const saved = JSON.parse(localStorage.getItem(concentrationKey) || '{}');
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) savedConcentrations = saved;
    } catch (_) { /* Invalid saved settings fall back to the supplied stock strengths. */ }
    if (typeof doseEngine !== 'undefined') Object.entries(savedConcentrations).forEach(([name, setting]) => {
    if (!setting || !doseEngine.setConcentration(name, setting.value, setting.unit)) delete savedConcentrations[name];
    });
    const readPatientWeight = (pid) => manualPatientWeights.get(String(pid)) || '';
    const manualMarker = (item) => item.manualNeeded && Object.values(item.manualNeeded).some(Boolean) ? MAN0 + encodeURIComponent(JSON.stringify({
    pid: item.pid, drug: item.drug, written: item.dose, instruction: item.doseConflict ? '용량 불일치' : '',
    weightValue: item.patientWeight, dilutionRatio: item.dilution?.valid === false ? 0 : (item.dilution?.nsRatio || 0),
    ...item.manualNeeded, values: item.manualValues || {},
    })) + MAN1 : '';
    const recalculatePatient = (p) => {
    if (!p) return;
    const chartWeight = p.chartWeight ?? p.weight;
    const manualWeight = readPatientWeight(p.pid);
    const missingChartWeight = !/^\d+(?:\.\d+)? kg$/.test(chartWeight || '');
    p.weight = missingChartWeight && Number(manualWeight) > 0 ? Number(manualWeight) + ' kg' : chartWeight;
    p.chartWeight = chartWeight;
    p.manualWeight = manualWeight;
    p.manualWeightNeeded = missingChartWeight;
    const sourceItems = Array.isArray(p.items) ? p.items : Object.values(p.items || {});
    p.items = sourceItems.map((item) => {
    const registered = typeof doseEngine !== 'undefined' && doseEngine.find(item.drug);
    const values = readManual(p.pid, item.drug);
    const weight = p.weight;
    const instruction = item.dilution && item.dilution.valid === false ? '희석 확인 필요' :
    (item.doseConflict ? '용량 불일치' : '');
    const calculation = typeof doseEngine !== 'undefined' ? doseEngine.calculate(item.drug, item.dose, weight,
    instruction, {
    written: values.dose && values.doseUnit ? values.dose + values.doseUnit : '',
    concentration: values.concentration,
    concentrationUnit: values.concentrationUnit,
    }) : undefined;
    return {
    ...item, calculation, manualValues: values, patientWeight: weight, manualNeeded: {
    dose: (!item.dose && (!registered || !(registered.dose > 0))) || item.doseConflict,
    concentration: !registered || !(registered.conc > 0),
    },
    };
    });
    };
    function makeSnapshot(rows) {
    const patients = {};
    rows.forEach((r) => {
    const p = patients[r.pid] = patients[r.pid] || {
    pid: r.pid, name: r.patient, code: r.code, breed: r.breed, weight: r.weight,
    cage: r.cage, predicted: false, items: {},
    };
    if (r.cage !== '미지정') p.cage = r.cage;
    if (r.weight && r.weight !== '- kg') p.weight = r.weight;
    if (r.predicted) p.predicted = true;
    const registered = typeof doseEngine !== 'undefined' && doseEngine.find(r.drug);
    const drug = registered ? registered.name : r.drug;
    const dose = normalizedDose(r.dose);
    const key = JSON.stringify([drug, dose, r.route, mergeDirective(r.note), mergeDirective(r.instruction), r.dilution?.label || '']);
    const item = p.items[key] = p.items[key] || {
    pid: r.pid, match: normDrug(drug) || normDrug(r.raw), drug, dose, route: r.route, frequency: r.frequency,
    note: r.note, instruction: r.instruction, dilution: r.dilution, doseConflict: !!r.doseConflict,
    conditional: !!r.conditional || COND.test(r.raw + ' ' + r.instruction), times: [],
    };
    if (!item.times.some((t) => timeStateKey(t) === timeStateKey(r))) {
    item.times.push({ tag: r.tag, hour: r.hour, order: r.order, cancelled: !!r.cancelled, frequency: r.frequency });
    }
    });
    Object.values(patients).forEach((p) => {
    p.items = Object.values(p.items).map((item) => ({
    ...item, times: item.times.sort((a, b) => a.order - b.order),
    }));
    recalculatePatient(p);
    });
    return { checkedAt: new Date().toISOString(), patients };
    }
    const AMPULE_SIZES = [
    { drug: 'SAM', label: 'SAM', size: 5 },
    { drug: 'Famotidine', label: 'Famotidine', size: 2 },
    { drug: 'Vitamin K', label: 'Vit K', size: 1 },
    { drug: 'Metoclopramide', label: 'Metoclopramide', size: 1 },
    { drug: 'Tramadol', label: 'Tramadol', size: 1 },
    ];
    const ampuleNeeds = (snapshot) => {
    const needs = new Map();
    const need = (drug) => {
    if (!needs.has(drug)) {
    const rule = AMPULE_SIZES.find((r) => r.drug === drug);
    needs.set(drug, { drug, label: rule ? rule.label : drug, size: rule ? rule.size : null, volume: 0, unresolved: 0 });
    }
    return needs.get(drug);
    };
    AMPULE_SIZES.forEach((rule) => need(rule.drug));
    Object.values(snapshot?.patients || {}).forEach((patient) => {
    (patient.items || []).forEach((item) => {
    if (item.conditional || !item.drug) return;
    const count = item.times.filter((time) => !time.cancelled).length;
    if (!count) return;
    const entry = need(item.drug);
    if (item.calculation?.volume == null) entry.unresolved += count;
    else entry.volume += item.calculation.volume * count;
    });
    });
    return [...needs.values()].map((item) => ({
    ...item, count: item.size && item.volume > 0 ? Math.ceil(item.volume / item.size - 1e-12) : 0,
    })).filter((item) => item.volume > 0 || item.unresolved);
    };
    const syringeNeeds = (snapshot) => {
    const counts = { 1: 0, 3: 0, 5: 0, 10: 0 };
    let unresolved = 0;
    Object.values(snapshot?.patients || {}).forEach((patient) => {
    (patient.items || []).forEach((item) => {
    if (item.conditional) return;
    const administrations = item.times.filter((time) => !time.cancelled).length;
    if (!administrations) return;
    const volume = item.calculation?.volume;
    if (volume == null || item.dilution?.valid === false) {
    unresolved += administrations;
    return;
    }
    const syringeVolume = volume * (1 + (item.dilution?.nsRatio || 0));
    if (!(syringeVolume > 0)) return;
    if (syringeVolume <= 1) counts[1] += administrations;
    else if (syringeVolume <= 3) counts[3] += administrations;
    else if (syringeVolume <= 5.5) counts[5] += administrations;
    else counts[10] += Math.ceil(syringeVolume / 10) * administrations;
    });
    });
    return { counts, unresolved };
    };
    const preparationItem = (item, prev = null, kind = '') => {
    const calc = item.calculation;
    const active = (x) => x.times.filter((t) => !t.cancelled);
    const allCancelled = item.times.length > 0 && active(item).length === 0;
    const oldTimes = new Map((prev ? active(prev) : []).map((t) => [timeKey(t), t]));
    const currentTimes = new Set(item.times.map(timeKey));
    const amountChanged = kind === 'added' || !!(prev &&
    (calc.volume !== prev.calculation?.volume || calc.text !== prev.calculation?.text ||
    JSON.stringify(item.dilution) !== JSON.stringify(prev.dilution)));
    const displayTimes = [...item.times].map((t) => {
    let text = t.cancelled ? (allCancelled ? excludedCancelled([t]) : excluded([t])) : timeLabel(t, item);
    if (prev && !t.cancelled && !oldTimes.has(timeKey(t))) text = orange(text);
    if (t.drawn && !t.cancelled) text = P0 + text + P1;
    return { order: t.order, text };
    });
    if (prev) active(prev).filter((t) => !currentTimes.has(timeKey(t)))
    .forEach((t) => displayTimes.push({ order: t.order, text: cancelled(timeLabel(t, prev)) }));
    const times = displayTimes.sort((a, b) => a.order - b.order).map((t) => t.text).join(', ');
    const dilutionText = calc.volume != null && item.dilution && item.dilution.valid !== false ?
    ' + NS ' + volumeText(calc.volume * item.dilution.nsRatio) + ' mL' : '';
    const amountText = calc.volume == null && item.dilution?.valid === false ?
    item.dilution.label + ' 확인 필요' : calc.text;
    const currentAmount = calc.volume != null ? calc.text + dilutionText : amountText;
    const plainAmount = calc.volume == null ? Q0 + amountText + Q1 : currentAmount;
    const amount = amountChanged && !allCancelled ? orange(plainAmount) : plainAmount;
    const route = prev && item.route !== prev.route ? orange(routeLabel(item.route) || '미기재') : routeLabel(item.route);
    let main = '\uE030' + item.drug + '\uE031 · ' + times + (route ? ' · ' + route : '');
    if (allCancelled) main = cancelled(main);
    else if (kind === 'added') main = orange(main);
    const dilutionBasis = item.dilution && item.dilution.valid !== false ? item.dilution.label : '';
    const doseBasis = calc.nonDefault ? '\uE00A' + calc.doseText + '\uE00B' + (calc.concText ? ' · ' + calc.concText : '') : calc.basis;
    const note = [item.note, item.instruction].filter(Boolean).join(', ');
    const noteChanged = prev && (item.note !== prev.note || item.instruction !== prev.instruction);
    const basisChanged = prev && (item.dose !== prev.dose || calc.basis !== prev.calculation?.basis);
    const basis = M0 + amount + M1 + (doseBasis ? ' · ' + (basisChanged ? orange(doseBasis) : doseBasis) : '') +
    (dilutionBasis ? ' · ' + dilutionBasis : '') +
    (note ? ' · ' + (noteChanged ? orange(note) : note) : '');
    return (kind === 'removed' ? cancelled(main) : main) +
    (basis ? '\n' + S0 + (kind === 'removed' || allCancelled ? cancelled(basis) : basis) + S1 : '') +
    (kind === 'removed' ? '' : manualMarker(item));
    };
    const rawItem = (item) => {
    if (item.calculation) return preparationItem(item);
    const label = [item.drug, item.dose, routeLabel(item.route)].filter(Boolean).join(' ');
    const extra = [item.note, item.instruction].filter(Boolean).join(', ');
    const allCancelled = item.times.length && item.times.every((time) => time.cancelled);
    const times = allCancelled ? item.times.map((time) => excludedCancelled([time])).join(', ') : orderedTimeText(item.times, item);
    const text = label + ' (' + times + ')' + (extra ? ' [' + extra + ']' : '');
    return allCancelled ? cancelled(text) : text;
    };
    function changedItem(item, prev, kind) {
    if (item.calculation) return preparationItem(item, prev, kind);
    let text;
    if (kind === 'added') text = orange(rawItem(item));
    else if (kind === 'removed') text = cancelled(rawItem(item));
    else {
    const field = (now, before) => {
    if (now === before) return now;
    return now ? orange(now) : '';
    };
    const route = item.route === prev.route ? routeLabel(item.route) :
    field(routeLabel(item.route), routeLabel(prev.route));
    const label = [field(item.drug, prev.drug), field(item.dose, prev.dose), route]
    .filter(Boolean).join(' ');
    const oldByTime = new Map(prev.times.map((t) => [timeKey(t), t]));
    const nowTimes = new Set(item.times.map(timeKey));
    const times = [];
    item.times.forEach((t) => {
    const old = oldByTime.get(timeKey(t));
    if (t.cancelled) { times.push({ order: t.order, text: excluded([t]) }); return; }
    if (!old) { times.push({ order: t.order, text: orange(timeLabel(t, item)) }); return; }
    if (old.cancelled) { times.push({ order: t.order, text: orange(timeLabel(t, item) + ' 재개') }); return; }
    times.push({ order: t.order, text: timeLabel(t, item) });
    });
    prev.times.forEach((t) => {
    if (!t.cancelled && !nowTimes.has(timeKey(t))) {
    times.push({ order: t.order, text: cancelled(timeLabel(t, prev)) });
    }
    });
    const extraNow = [item.note, item.instruction].filter(Boolean).join(', ');
    const extraOld = [prev.note, prev.instruction].filter(Boolean).join(', ');
    const extra = extraNow === extraOld ? extraNow : extraNow ? orange(extraNow) : '';
    text = label + ' (' + times.sort((a, b) => a.order - b.order).map((t) => t.text).join(', ') + ')' +
    (extra ? ' [' + extra + ']' : '');
    }
    return text;
    }
    const sameItem = (a, b) => a.drug === b.drug && a.dose === b.dose && a.route === b.route &&
    a.doseConflict === b.doseConflict &&
    JSON.stringify(a.calculation) === JSON.stringify(b.calculation) &&
    (a.dilution?.label || '') === (b.dilution?.label || '') &&
    a.note === b.note && a.instruction === b.instruction &&
    a.times.map(timeStateKey).join(',') === b.times.map(timeStateKey).join(',');
    function compareSnapshot(current, previous, states, byId = false) {
    const normal = [], cond = [];
    let events = 0;
    let changedPatients = 0;
    const changeKinds = { changed: 0 };
    const ids = new Set([...Object.keys(current.patients), ...Object.keys(previous ? previous.patients : {})]);
    ids.forEach((pid) => {
    const priorEvents = events;
    const patientKinds = { added: false, changed: false, removed: false, status: false };
    const now = current.patients[pid];
    const old = previous && previous.patients[pid];
    const p = now || old;
    const state = states[pid] || {};
    const extended = !!(old && old.predicted && !now?.predicted && state.extended);
    const discharged = !!(!now && old && state.discharged);
    const nowChartWeight = now?.chartWeight || now?.weight;
    const oldChartWeight = old?.chartWeight || old?.weight;
    const weightChanged = !!(now && old && nowChartWeight && oldChartWeight &&
    nowChartWeight !== '- kg' && oldChartWeight !== '- kg' && nowChartWeight !== oldChartWeight);
    const title = patientTitle(p.name, p.code, p.breed, p.weight || '- kg');
    let status = '';
    if (now?.predicted) status = '미연장';
    else if (extended) { status = '연장'; events += 1; patientKinds.status = true; }
    else if (discharged) { status = '퇴원'; events += 1; patientKinds.status = true; }
    if (weightChanged) { events += 1; patientKinds.changed = true; }
    const summary = [];
    if (weightChanged) summary.push('체중 변경');
    const currentItems = now ? now.items : [];
    const oldItems = old ? old.items : [];
    const used = new Set();
    const lines = [], conds = [], lineItems = [], condItems = [];
    currentItems.forEach((item) => {
    const ids = byId ? new Set(item.times.map((time) => time.preparationId).filter(Boolean)) : null;
    let pi = ids && ids.size ? oldItems.findIndex((candidate, i) => !used.has(i) && candidate.match === item.match &&
    candidate.times.some((time) => ids.has(time.preparationId))) : -1;
    if (pi < 0) pi = oldItems.findIndex((candidate, i) => !used.has(i) && candidate.match === item.match && sameItem(candidate, item));
    if (pi < 0) pi = oldItems.findIndex((candidate, i) => !used.has(i) && candidate.match === item.match);
    const prev = pi >= 0 ? oldItems[pi] : null;
    if (pi >= 0) used.add(pi);
    const changed = !prev || !sameItem(item, prev);
    if (changed) {
    events += 1;
    patientKinds[prev ? 'changed' : 'added'] = true;
    summary.push(prev ? changeTag(prev, item, extended) : '주사제 추가');
    }
    const line = changedItem(item, prev, prev ? 'changed' : 'added');
    (item.conditional ? conds : lines).push(line);
    (item.conditional ? condItems : lineItems).push({ item, removed: false, previous: prev });
    });
    oldItems.forEach((item, i) => {
    if (used.has(i)) return;
    if (!item.times.some((time) => !time.cancelled)) return;
    events += 1;
    patientKinds.removed = true;
    const line = changedItem(item, null, 'removed');
    (item.conditional ? conds : lines).push(line);
    (item.conditional ? condItems : lineItems).push({ item, removed: true });
    });
    const updated = events > priorEvents;
    if (updated) {
    changedPatients += 1;
    changeKinds.changed += 1;
    }
    if (lines.length) normal.push({
    updated,
    title, pid: p.pid, weight: p.weight, previousWeight: weightChanged ? old.weight : '',
    manualWeightNeeded: !!now?.manualWeightNeeded, manualWeight: now?.manualWeight || '', cage: p.cage, status,
    sortName: p.name, sortCage: p.cage, body: lines, preparationRows: lineItems, note: '', changeSummary: orderTags(summary),
    });
    if (conds.length) cond.push({
    updated: updated && !lines.length,
    title, pid: p.pid, weight: p.weight, previousWeight: weightChanged ? old.weight : '',
    manualWeightNeeded: !!now?.manualWeightNeeded, manualWeight: now?.manualWeight || '', cage: p.cage, status,
    sortName: p.name, sortCage: p.cage, body: conds, preparationRows: condItems, note: '',
    changeSummary: lines.length ? [] : orderTags(summary),
    });
    });
    return { normal, cond, changes: changedPatients, changeKinds };
    }
    const baselineKey = (date) => INJ_BASELINE + currentHospitalId() + ':' + date;
    const readyKey = (date) => 'vetsync-prepared-v1:' + currentHospitalId() + ':' + date;
    const memoKey = () => 'vetsync-handoff-memo-v1:' + currentHospitalId();
    const loadMemos = () => {
    try {
    const saved = JSON.parse(localStorage.getItem(memoKey()) || '{}');
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {};
    const limit = Date.now() - 7 * 24 * 3600 * 1000;
    return Object.fromEntries(Object.entries(saved).filter(([, memo]) =>
    memo && typeof memo.text === 'string' && memo.text && new Date(memo.at).getTime() > limit));
    } catch (_) { return {}; }
    };
    const saveMemo = (pid, text, name = '') => {
    const memos = loadMemos();
    if (String(text).trim()) memos[pid] = { text: String(text), at: new Date().toISOString(), ...(name ? { name: String(name) } : {}) };
    else delete memos[pid];
    return storageSet(memoKey(), JSON.stringify(memos)) ? memos[pid] || null : false;
    };
    const memoResetKey = () => 'vetsync-handoff-memo-reset-v1:' + currentHospitalId();
    const resetMemosForDay = (date) => {
    try { if (localStorage.getItem(memoResetKey()) === date) return 0; } catch (_) { return 0; }
    const memos = loadMemos();
    const kept = Object.fromEntries(Object.entries(memos).filter(([, memo]) => {
    const at = new Date(memo.at);
    return !Number.isNaN(at.getTime()) && ymd(at) >= date;
    }));
    const count = Object.keys(memos).length - Object.keys(kept).length;
    if (!writeReviewStorage([[memoKey(), Object.keys(kept).length ? JSON.stringify(kept) : null], [memoResetKey(), date]])) return 0;
    return count;
    };
    const memoFor = (memos, group) => {
    const memo = memos[group.pid];
    if (!memo) return null;
    return memo.name && group.sortName && memo.name !== group.sortName ? null : memo;
    };
    const preparationArchiveKey = (date) => 'vetsync-preparation-archive-v1:' + currentHospitalId() + ':' + date;
    const loadPreparationArchive = (date) => {
    try { return JSON.parse(localStorage.getItem(preparationArchiveKey(date)) || localStorage.getItem(readyKey(date)) || '{}'); }
    catch (_) { return {}; }
    };
    const loadReady = (date) => {
    try {
    const records = JSON.parse(localStorage.getItem(readyKey(date))) || {};
    const valid = Object.fromEntries(Object.entries(records).filter(([, record]) =>
    record && record.pid && record.patient && (record.completed === true ||
    (record.item && record.time && typeof record.signature === 'string'))));
    const baseline = loadBaseline(date);
    if (baseline) {
    const entries = preparationEntries(baseline, true);
    Object.entries(baseline.patients).forEach(([pid, patient]) => {
    const active = entries.filter((entry) => entry.pid === pid && !entry.time.cancelled && !entry.item.conditional);
    if (!valid[patientReadyKey(pid)] && active.length && active.every((entry) => valid[entry.id])) {
    valid[patientReadyKey(pid)] = { pid, patient: { ...patient, items: [] }, completed: true };
    saveReady(date, valid);
    }
    });
    }
    return valid;
    }
    catch (_) { return {}; }
    };
    const saveReady = (date, records) => {
    return storageSet(readyKey(date), JSON.stringify(records));
    };
    const patientReadyKey = (pid) => '@patient:' + pid;
    const preparedScope = (records, pid) => {
    const record = records[patientReadyKey(pid)];
    if (!record?.completed) return null;
    return Array.isArray(record.times) ? new Set(record.times) : 'all';
    };
    const scopeCovers = (scope, time) => scope === 'all' || !!(scope && scope.has(timeKey(time)));
    const togglePatientReady = (records, pid, selected, checked, entries, patient, preparedAt = new Date().toISOString()) => {
    const next = { ...records };
    const chosen = selectionList(selected);
    const inSel = (time) => inSelection(chosen, time);
    const scope = preparedScope(next, pid);
    const prior = next[patientReadyKey(pid)];
    Object.keys(next).filter((key) => next[key].pid === pid && key !== patientReadyKey(pid) &&
    (!chosen.length || !next[key].time || inSel(next[key].time))).forEach((key) => delete next[key]);
    if (!chosen.length) delete next[patientReadyKey(pid)];
    const own = [...entries].filter((entry) => entry.pid === pid && !entry.time.cancelled && !entry.item.conditional);
    const activeKeys = [...new Set(own.map((entry) => timeKey(entry.time)))];
    if (checked) {
    if (!patient) return null;
    const times = !chosen.length || scope === 'all' ? null : [...new Set([...(scope instanceof Set ? scope : []), ...chosen])];
    next[patientReadyKey(pid)] = { pid, patient: { ...patient, items: [] }, completed: true, preparedAt,
    ...(times ? { times } : {}) };
    own.filter((entry) => inSel(entry.time)).forEach((entry) => {
    next[entry.id] = { pid, patient: { ...entry.patient, items: [] },
    item: { ...entry.item, times: [entry.time] }, time: entry.time, signature: entry.signature, preparedAt };
    });
    } else if (chosen.length && scope) {
    const left = (scope === 'all' ? activeKeys : [...scope]).filter((key) => !chosen.includes(key));
    if (left.length) next[patientReadyKey(pid)] = { ...prior, times: left };
    else delete next[patientReadyKey(pid)];
    }
    return next;
    };
    const isPatientReady = (pid, records, entries) => {
    if (records[patientReadyKey(pid)]?.completed) return true;
    const active = [...entries.values()].filter((entry) => entry.pid === pid && !entry.time.cancelled && !entry.item.conditional);
    return active.length > 0 && active.every((entry) => !!records[entry.id]);
    };
    const preparationSignature = (item, time, removed = false) => JSON.stringify({
    drug: item.match, dose: item.dose, route: item.route,
    volume: item.calculation?.volume ?? null, basis: item.calculation?.basis || '',
    calculationText: item.calculation?.text || '', doseConflict: item.doseConflict || false,
    dilution: item.dilution || null, note: item.note, instruction: item.instruction,
    conditional: item.conditional, cancelled: !!time.cancelled || removed,
    });
    const preparationEntries = (snapshot, keep = false) => {
    const entries = [];
    const fits = (id, pid, item, time) => {
    try { const [p, m, k] = JSON.parse(id); return p === pid && m === item.match && k === timeKey(time); } catch (_) { return false; }
    };
    Object.entries(snapshot.patients).forEach(([pid, patient]) => {
    const taken = new Set();
    if (keep) patient.items.forEach((item) => item.times.forEach((time) => {
    if (typeof time.preparationId === 'string' && fits(time.preparationId, pid, item, time) && !taken.has(time.preparationId)) taken.add(time.preparationId);
    else delete time.preparationId;
    }));
    const counts = new Map();
    patient.items.forEach((item) => item.times.forEach((time) => {
    let id = keep ? time.preparationId : undefined;
    if (!id) {
    const base = JSON.stringify([pid, item.match, timeKey(time)]);
    let ordinal = counts.get(base) || 0;
    while (taken.has(JSON.stringify([pid, item.match, timeKey(time), ordinal]))) ordinal += 1;
    counts.set(base, ordinal + 1);
    id = JSON.stringify([pid, item.match, timeKey(time), ordinal]);
    taken.add(id);
    }
    time.preparationId = id;
    entries.push({ id, pid, patient, item, time, signature: preparationSignature(item, time) });
    }));
    });
    return entries;
    };
    const filterInjectionSnapshot = (snapshot, selectedTime, keep = false) => {
    const copy = JSON.parse(JSON.stringify(snapshot));
    preparationEntries(copy, keep);
    Object.entries(copy.patients).forEach(([pid, patient]) => {
    patient.items = patient.items.map((item) => ({ ...item,
    times: item.times.filter((time) => !selectedTime || timeKey(time) === selectedTime),
    })).filter((item) => item.times.length);
    if (!patient.items.length) delete copy.patients[pid];
    });
    return copy;
    };
    const pairPreviousItem = (oldItems, used, item) => {
    let index = oldItems.findIndex((candidate, i) => !used.has(i) && candidate.match === item.match && sameItem(candidate, item));
    if (index < 0) index = oldItems.findIndex((candidate, i) => !used.has(i) && candidate.match === item.match);
    if (index >= 0) used.add(index);
    return index >= 0 ? oldItems[index] : null;
    };
    const alignPreparationIds = (current, previous) => {
    Object.entries(current.patients).forEach(([pid, patient]) => {
    const oldItems = previous.patients[pid]?.items || [];
    const taken = new Set(oldItems.flatMap((item) => item.times.map((time) => time.preparationId)).filter(Boolean));
    const assigned = new Set();
    const used = new Set();
    const pending = [];
    patient.items.forEach((item) => {
    if (!item.times.length) return;
    const prior = pairPreviousItem(oldItems, used, item);
    item.times.forEach((time) => {
    const same = prior?.times.find((old) => old.preparationId && timeKey(old) === timeKey(time) && !assigned.has(old.preparationId));
    if (same) { time.preparationId = same.preparationId; assigned.add(same.preparationId); }
    else pending.push({ item, time });
    });
    });
    pending.forEach(({ item, time }) => {
    let id = time.preparationId;
    for (let ordinal = 0; !id || taken.has(id) || assigned.has(id); ordinal += 1) {
    id = JSON.stringify([pid, item.match, timeKey(time), ordinal]);
    }
    time.preparationId = id;
    assigned.add(id);
    });
    });
    return current;
    };
    const alignedBaseline = (snapshot, previousSnapshot) => {
    const copy = JSON.parse(JSON.stringify(snapshot));
    preparationEntries(copy);
    return previousSnapshot ? alignPreparationIds(copy, filterInjectionSnapshot(previousSnapshot, '', true)) : copy;
    };
    const readyAmount = (item) => {
    const calc = item.calculation;
    let amount = calc?.text || item.dose || '용량 확인 필요';
    if (calc?.volume != null && item.dilution?.valid !== false && item.dilution?.nsRatio) {
    amount += ' + NS ' + volumeText(calc.volume * item.dilution.nsRatio) + ' mL';
    }
    return [amount, item.route].filter(Boolean).join(' · ');
    };
    const changeReadyKey = () => 'vetsync-changed-preparation-v1:' + currentHospitalId();
    const loadChangeReady = (date) => {
    try {
    const saved = JSON.parse(localStorage.getItem(changeReadyKey()) || 'null');
    return saved?.date === date && saved.checks && typeof saved.checks === 'object' && !Array.isArray(saved.checks) ? saved.checks : {};
    } catch (_) { return {}; }
    };
    const changeIsReady = (observation, checks, id) => checks[id]?.from === observation.from && checks[id]?.to === observation.signature;
    const setChangeReady = (view, checks, ids, completed) => {
    const scopes = new Set(ids.map((id) => view.observations.get(id)?.scope).filter(Boolean));
    const next = { ...checks };
    view.observations.forEach((observation, id) => {
    if (!scopes.has(observation.scope)) return;
    if (!completed) delete next[id];
    else next[id] = { pid: observation.pid, from: observation.from, to: observation.signature };
    });
    return next;
    };
    function injectionDisplay(sections, selectedTime, records, completedChanges = {}) {
    const selected = selectionList(selectedTime);
    const previous = filterInjectionSnapshot(sections.previousSnapshot, '', true);
    const current = alignPreparationIds(filterInjectionSnapshot(sections.snapshot, ''), previous);
    const entries = new Map(preparationEntries(current, true).map((entry) => [entry.id, entry]));
    Object.entries(records).forEach(([id, record]) => {
    if (record.completed) return;
    if (entries.has(id)) return;
    if (record.inactive) return;
    const oldPatient = previous.patients[record.pid];
    if (oldPatient?.items.some((item) => item.times.some((time) => time.preparationId === id))) return;
    const patient = previous.patients[record.pid] ||= { ...record.patient, items: [] };
    patient.items.push({ ...record.item, times: [{ ...record.time, preparationId: id }] });
    });
    const select = (snapshot) => {
    Object.entries(snapshot.patients).forEach(([pid, patient]) => {
    patient.items = patient.items.map((item) => ({ ...item,
    times: item.times.filter((time) => inSelection(selected, time)),
    })).filter((item) => item.times.length);
    if (!patient.items.length) delete snapshot.patients[pid];
    });
    return snapshot;
    };
    const compared = compareSnapshot(select(current), select(previous), sections.states, true);
    const display = [{ ...sections[0], groups: compared.normal }];
    if (compared.cond.length) display.push({ heading: '조건부', groups: compared.cond });
    const observations = new Map();
    display.forEach((section) => section.groups.forEach((group) => {
    group.updated = sections.some((original) => original.groups.some((patient) => patient.pid === group.pid && patient.updated));
    if (group.updated && selected.length && !group.changeSummary?.length) {
    const other = sections.flatMap((original) => original.groups)
    .filter((patient) => patient.pid === group.pid).flatMap((patient) => patient.changeSummary || []);
    if (other.length) group.changeSummary = orderTags(other);
    }
    const scope = preparedScope(records, group.pid);
    const visible = group.preparationRows.map(({ item, removed }) => removed || item.conditional ? [] :
    item.times.filter((time) => !time.cancelled));
    const visibleTimes = visible.flat();
    group.prepared = scope ? visibleTimes.every((time) => scopeCovers(scope, time)) :
    isPatientReady(group.pid, records, entries);
    group.rowPrepared = visible.map((times) => group.prepared || (!!scope && times.length > 0 &&
    times.every((time) => scopeCovers(scope, time))));
    group.preparedTimes = scope instanceof Set && !group.prepared ? keyTimesText(scope) : '';
    group.preparationChanged = [];
    const changedKeys = [];
    const slotTags = [];
    group.preparationHtml = group.preparationRows.map(({ item, removed, previous: prior }, index) => {
    const changeGroups = new Map();
    const slots = item.times.map((time) => ({ item, time, removed }));
    if (prior) prior.times.filter((time) => !item.times.some((now) => timeKey(now) === timeKey(time)))
    .forEach((time) => slots.push({ item: prior, time, removed: true }));
    slots.sort((a, b) => a.time.order - b.time.order).forEach(({ item, time, removed }) => {
    const id = time.preparationId;
    const record = records[id];
    const inactive = removed || time.cancelled;
    const signature = preparationSignature(item, time, removed);
    const from = record?.signature || null;
    const observation = { item, time, signature, inactive, pid: group.pid, from,
    scope: JSON.stringify([group.pid, item.match, from, signature, inactive]) };
    observations.set(id, observation);
    const changed = record ? record.signature !== signature :
    (scope ? scopeCovers(scope, time) : group.prepared) && !inactive && !item.conditional;
    if (!changed) return;
    (changedKeys[index] ||= new Set()).add(timeKey(time));
    group.updated = true; group.readyChanged = true;
    if (!changeIsReady(observation, completedChanges, id)) group.preparationChanged[index] = true;
    const label = (time.tag === '내일' ? '내일 ' : '') + time.hour + '시';
    const key = inactive ? 'inactive' : 'active';
    if (!changeGroups.has(key)) changeGroups.set(key, { inactive, labels: [], ids: [] });
    const change = changeGroups.get(key);
    change.labels.push(label); change.ids.push(id);
    const slotOnly = (x) => ({ ...x, times: (x.times || []).filter((t) => timeKey(t) === timeKey(time)) });
    if (!removed) slotTags.push(record?.item && !time.cancelled ? changeTag(slotOnly(record.item), slotOnly(item)) : item.drug);
    });
    const changes = [...changeGroups.values()].map((change) => {
    const completed = change.ids.every((id) => changeIsReady(observations.get(id), completedChanges, id));
    return '<div class="vsp-ready-slot vsp-ready-changed' + (completed ? ' vsp-ready-prepared' : '') + '" title="' + esc(change.labels.join(', ')) + '">' +
    '<span class="vsp-change-actions"><label class="vsp-change-prepared-control" title="' + (change.inactive ? '취소된 주사 정리 완료' : '변경된 주사 준비 완료') + '"><input type="checkbox" data-change-prepared="' + encodeURIComponent(JSON.stringify(change.ids)) + '" aria-label="' +
    esc(group.sortName + ' ' + item.drug + (change.inactive ? ' 제외분 정리 완료' : ' 변경분 준비 완료')) + '"' + (completed ? ' checked' : '') + '><span>' + (change.inactive ? '정리 완료' : '준비 완료') + '</span></label>' +
    '<button title="준비한 주사를 현재 오더와 대조한 뒤 확인" data-ready-confirm="' + encodeURIComponent(JSON.stringify(change.ids)) + '">변경 확인</button></span></div>';
    }).join('');
    return changes ? '<div class="vsp-ready-row">' + changes + '</div>' : '';
    });
    if (slotTags.length) group.changeSummary = orderTags([...(group.changeSummary || []), ...slotTags]);
    group.drawnTimes = [];
    if (!scope) return;
    group.preparationRows.forEach(({ item, removed, previous: prior }, index) => {
    if (removed || item.conditional || group.rowPrepared[index] || !item.calculation) return;
    const drawn = (time) => !time.cancelled && scopeCovers(scope, time) && !changedKeys[index]?.has(timeKey(time));
    if (!item.times.some(drawn)) return;
    const kind = prior ? 'changed' : 'added';
    if (changedItem(item, prior, kind) !== group.body[index]) return;
    group.body = [...group.body];
    group.body[index] = changedItem({ ...item, times: item.times.map((time) => drawn(time) ? { ...time, drawn: true } : time) }, prior, kind);
    group.drawnTimes[index] = item.times.filter(drawn).map(plainTimeLabel);
    });
    }));
    return { display, snapshot: current, entries, observations };
    }
    const acknowledgePrepared = (view, records, keys = [...view.observations.keys()]) => {
    const next = { ...records };
    const confirmedAt = new Date().toISOString();
    keys.forEach((key) => {
    const observation = view.observations.get(key);
    if (!observation || (!records[key] && !scopeCovers(preparedScope(records, observation.pid), observation.time))) return;
    const patient = view.entries.get(key)?.patient || records[key]?.patient;
    if (!patient) return;
    next[key] = { ...(records[key] || { pid: observation.pid, patient: { ...patient, items: [] }, preparedAt: confirmedAt }),
    item: { ...observation.item, times: [observation.time] }, time: observation.time,
    signature: observation.signature, inactive: !!observation.inactive, confirmedAt };
    });
    return next;
    };
    const reviewHistoryKey = () => 'vetsync-review-history-v1:' + currentHospitalId();
    const loadReviewState = (date) => {
    try {
    const saved = JSON.parse(localStorage.getItem(reviewHistoryKey()) || 'null');
    const expand = (entry) => entry?.sameBaseline ? { ...entry, afterBaseline: entry.beforeBaseline, sameBaseline: undefined } : entry;
    const clean = (history) => Array.isArray(history) ? history.map(expand).filter((entry) => entry && entry.readyChanges &&
    ['bulk', 'individual'].includes(entry.kind) &&
    (entry.beforeBaseline === null || typeof entry.beforeBaseline === 'string') &&
    (entry.afterBaseline === null || typeof entry.afterBaseline === 'string')).slice(-10) : [];
    return saved?.date === date ? { entries: clean(saved.entries), redo: clean(saved.redo) } : { entries: [], redo: [] };
    } catch (_) { return { entries: [], redo: [] }; }
    };
    const loadReviewHistory = (date) => loadReviewState(date).entries;
    const compactReview = (entry) => entry.afterBaseline === entry.beforeBaseline && entry.beforeBaseline !== null ?
    { ...entry, afterBaseline: undefined, sameBaseline: true } : entry;
    const reviewHistoryValue = (date, history, forward = []) => {
    const entries = history.slice(-10).map(compactReview);
    const redo = forward.slice(-10).map(compactReview);
    let value = JSON.stringify({ date, entries, redo });
    while (entries.length + redo.length > 1 && value.length > 200000) {
    if (entries.length) entries.shift();
    else redo.shift();
    value = JSON.stringify({ date, entries, redo });
    }
    return value;
    };
    const PANEL_DATED = [
    ['vetsync-injection-baseline-v3:', 'today'],
    ['vetsync-prepared-v1:', 'today'],
    ['vetsync-preparation-archive-v1:', 'archive'],
    ];
    const PANEL_LEGACY = ['vetsync-injection-baseline-v1:', 'vetsync-injection-baseline-v2:', 'vetsync-manual-dose-v1:', 'vetsync-injection-monitor-v1'];
    const REVIEW_PREFIX = 'vetsync-review-history-v1:';
    const CHANGE_PREFIX = 'vetsync-changed-preparation-v1:';
    const MEMO_PREFIX = 'vetsync-handoff-memo-v1:';
    const PRUNE_LEVELS = [
    { today: 2, archive: 7, history: 10 },
    { today: 1, archive: 3, history: 3 },
    { today: 1, archive: 1, history: 1 },
    { today: 1, archive: 0, history: 0 },
    ];
    const storageKeys = () => {
    const keys = [];
    try {
    for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i);
    if (key != null) keys.push(key);
    }
    } catch (_) { /* 목록을 못 읽으면 아무것도 지우지 않는다. */ }
    return keys;
    };
    const storageUsage = () => {
    let panel = 0, total = 0;
    storageKeys().forEach((key) => {
    let size = key.length;
    try { size += (localStorage.getItem(key) || '').length; } catch (_) { /* 읽지 못한 값은 세지 않는다. */ }
    total += size;
    if (key.startsWith('vetsync-')) panel += size;
    });
    return { panel, total };
    };
    const trimReviewValue = (value, count) => {
    try {
    const saved = JSON.parse(value);
    const entries = Array.isArray(saved?.entries) && count > 0 ? saved.entries.slice(-count) : [];
    return JSON.stringify({ date: saved?.date, entries, redo: [] });
    } catch (_) { return value; }
    };
    const prunePanelStorage = (level = 0, keep = [], today = ymd(new Date())) => {
    const rule = PRUNE_LEVELS[Math.min(level, PRUNE_LEVELS.length - 1)];
    const from = (days) => days > 0 ? shift(today, 1 - days) : '9999-12-31';
    const protect = new Set(keep);
    const read = (key) => { try { return JSON.parse(localStorage.getItem(key)); } catch (_) { return null; } };
    const removed = [];
    const drop = (key) => { try { localStorage.removeItem(key); removed.push(key); } catch (_) { /* 다음 키로 넘어간다. */ } };
    storageKeys().forEach((key) => {
    if (protect.has(key) || !key.startsWith('vetsync-')) return;
    if (PANEL_LEGACY.some((prefix) => key.startsWith(prefix))) return drop(key);
    const dated = PANEL_DATED.find(([prefix]) => key.startsWith(prefix));
    if (dated) {
    const date = (key.match(/:(\d{4}-\d{2}-\d{2})$/) || [])[1];
    if (date && date < today && date < from(rule[dated[1]])) drop(key);
    return;
    }
    if (key.startsWith(REVIEW_PREFIX) || key.startsWith(CHANGE_PREFIX)) {
    const saved = read(key);
    if (!saved || typeof saved.date !== 'string' || saved.date < from(rule.today)) return drop(key);
    if (key.startsWith(REVIEW_PREFIX) && level > 0) {
    if (rule.history <= 0) return drop(key);
    try { localStorage.setItem(key, trimReviewValue(localStorage.getItem(key), rule.history)); } catch (_) { drop(key); }
    }
    return;
    }
    if (key.startsWith(MEMO_PREFIX)) {
    const saved = read(key);
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return drop(key);
    const limit = Date.now() - 7 * 24 * 3600 * 1000;
    const kept = Object.fromEntries(Object.entries(saved).filter(([, memo]) =>
    memo && typeof memo.text === 'string' && memo.text && new Date(memo.at).getTime() > limit));
    if (!Object.keys(kept).length) return drop(key);
    if (Object.keys(kept).length < Object.keys(saved).length) {
    try { localStorage.setItem(key, JSON.stringify(kept)); } catch (_) { /* 다음 정리 때 다시 시도한다. */ }
    }
    }
    });
    return removed;
    };
    const writeStorageOnce = (updates) => {
    const written = [];
    try {
    updates.forEach(([key, value]) => {
    const previous = localStorage.getItem(key);
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
    written.push([key, previous]);
    });
    return true;
    } catch (_) {
    written.reverse().forEach(([key, previous]) => {
    try {
    if (previous === null) localStorage.removeItem(key);
    else localStorage.setItem(key, previous);
    } catch (_) { /* Keep the current screen unchanged when storage is unavailable. */ }
    });
    return false;
    }
    };
    const writeReviewStorage = (updates) => {
    if (writeStorageOnce(updates)) return true;
    const keep = updates.map(([key]) => key);
    for (let level = 0; level < PRUNE_LEVELS.length; level += 1) {
    prunePanelStorage(level, keep);
    const rule = PRUNE_LEVELS[level];
    const shrunk = updates.map(([key, value]) => [key, level > 0 && value !== null && key.startsWith(REVIEW_PREFIX) ?
    (rule.history > 0 ? trimReviewValue(value, rule.history) : null) : value]);
    if (writeStorageOnce(shrunk)) return true;
    }
    return false;
    };
    const storageSet = (key, value) => writeReviewStorage([[key, value]]);
    const storageAlert = (message) => {
    const usage = storageUsage();
    const mb = (n) => (n * 2 / 1048576).toFixed(1);
    alert(message + '\n오래된 패널 기록을 지워도 공간이 부족합니다. (사용 중: 전체 ' + mb(usage.total) + 'MB, 이 중 패널 ' + mb(usage.panel) + 'MB)');
    };
    const saveInjectionReview = (date, snapshot, records, kind = 'bulk') => {
    try {
    const previousReady = JSON.parse(localStorage.getItem(readyKey(date)) || '{}');
    const beforeBaseline = localStorage.getItem(baselineKey(date));
    const afterBaseline = kind === 'bulk' ? JSON.stringify(snapshot) : beforeBaseline;
    const readyChanges = {};
    new Set([...Object.keys(previousReady || {}), ...Object.keys(records)]).forEach((key) => {
    const before = previousReady?.[key] || null;
    const after = records[key] || null;
    if (JSON.stringify(before) !== JSON.stringify(after)) readyChanges[key] = { before, after };
    });
    const history = loadReviewHistory(date);
    history.push({ kind, beforeBaseline, afterBaseline, readyChanges });
    return writeReviewStorage([
    [readyKey(date), JSON.stringify(records)],
    [baselineKey(date), afterBaseline],
    [reviewHistoryKey(), reviewHistoryValue(date, history)],
    ]);
    } catch (_) { return false; }
    };
    const moveInjectionReview = (date, direction) => {
    try {
    const state = loadReviewState(date);
    const entry = (direction === 'undo' ? state.entries : state.redo).pop();
    const from = direction === 'undo' ? 'after' : 'before';
    const to = direction === 'undo' ? 'before' : 'after';
    if (!entry || localStorage.getItem(baselineKey(date)) !== entry[from + 'Baseline']) return false;
    const records = JSON.parse(localStorage.getItem(readyKey(date)) || '{}');
    Object.entries(entry.readyChanges).forEach(([key, change]) => {
    if (JSON.stringify(records[key] || null) !== JSON.stringify(change[from])) return;
    if (change[to] === null) delete records[key];
    else records[key] = change[to];
    });
    (direction === 'undo' ? state.redo : state.entries).push(entry);
    return writeReviewStorage([
    [readyKey(date), JSON.stringify(records)],
    [baselineKey(date), entry[to + 'Baseline']],
    [reviewHistoryKey(), reviewHistoryValue(date, state.entries, state.redo)],
    ]);
    } catch (_) { return false; }
    };
    const undoInjectionReview = (date) => moveInjectionReview(date, 'undo');
    const redoInjectionReview = (date) => moveInjectionReview(date, 'redo');
    const checkedTime = (value) => {
    if (!value) return '시간 미기록';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '시간 미기록' : pad(date.getHours()) + ':' + pad(date.getMinutes());
    };
    const loadBaseline = (date) => {
    try { return JSON.parse(localStorage.getItem(baselineKey(date))) || null; }
    catch (_) { return null; }
    };
    const saveBaseline = (date, snapshot) => {
    return storageSet(baselineKey(date), JSON.stringify(snapshot));
    }
    async function injections(date, force = false) {
    const next = shift(date, 1);
    const today = await collect(date, force);
    const tomorrow = await collect(next, force);
    const weightByPatient = new Map();
    const todayPatientIds = new Set(today.charts.map((chart) => String(chart.patient.patientId)));
    const rememberWeight = (chart, detail) => {
    const weight = latestWeight(detail, chart);
    if (weight !== '- kg') weightByPatient.set(String(chart.patient.patientId), weight);
    };
    today.charts.forEach((chart, i) => rememberWeight(chart, today.details[i]));
    const allPatientIds = new Set([...todayPatientIds, ...tomorrow.charts.map((chart) => String(chart.patient.patientId))]);
    const missingWeightIds = [...allPatientIds].filter((pid) => !weightByPatient.has(pid));
    const yesterday = await yesterdayWeights(date, missingWeightIds);
    yesterday.forEach((weight, pid) => weightByPatient.set(pid, weight));
    const weightFor = (chart) => weightByPatient.get(String(chart.patient.patientId)) || '- kg';
    const rows = [];
    const states = {};
    today.charts.forEach((c) => {
    states[String(c.patient.patientId)] = { discharged: !!c.discharged, extended: false };
    });
    const discharged = new Set(today.charts.filter((c) => c.discharged).map((c) => String(c.patient.patientId)));
    today.charts.forEach((c, i) => {
    if (!c.discharged) rows.push(...pickInj(c, today.details[i], date, EVENING, '오늘', true, weightFor(c)));
    });
    const extended = new Set(tomorrow.charts
    .filter((c) => !c.discharged && !discharged.has(String(c.patient.patientId)))
    .map((c) => String(c.patient.patientId)));
    extended.forEach((pid) => {
    states[pid] = states[pid] || { discharged: false, extended: false };
    states[pid].extended = true;
    });
    tomorrow.charts.forEach((c, i) => {
    if (!c.discharged && !discharged.has(String(c.patient.patientId))) {
    rows.push(...pickInj(c, tomorrow.details[i], next, NEXT, '내일', true, weightFor(c)));
    }
    });
    today.charts.forEach((c, i) => {
    if (extended.has(String(c.patient.patientId)) || c.discharged) return;
    pickInj(c, today.details[i], date, NEXT, '내일', false, weightFor(c))
    .forEach((r) => rows.push({ ...r, predicted: true }));
    });
    const snapshot = makeSnapshot(rows);
    let previous = loadBaseline(date);
    const firstCheck = !previous;
    if (!previous) { saveBaseline(date, snapshot); previous = snapshot; }
    const memosCleared = resetMemosForDay(date);
    const g = compareSnapshot(snapshot, previous, states);
    const out = [{ heading: date + ' 17시 ~ ' + next + ' 15시 주사', groups: g.normal }];
    out[0].reviewNote = firstCheck ? '현재 확인 ' + checkedTime(snapshot.checkedAt) :
    '이전 확인 ' + checkedTime(previous.checkedAt) + ' → 현재 확인 ' + checkedTime(snapshot.checkedAt);
    if (g.cond.length) out.push({ heading: '조건부', groups: g.cond });
    out.changeCount = g.changes;
    out.changeKinds = g.changeKinds;
    out.snapshot = snapshot;
    out.previousSnapshot = previous;
    out.states = states;
    out.baselineKey = baselineKey(date);
    out.firstCheck = firstCheck;
    out.memosCleared = memosCleared;
    return out;
    }
    const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const manualHtml = (encoded) => {
    let data;
    try { data = JSON.parse(decodeURIComponent(encoded)); } catch (_) { return ''; }
    const v = { ...(data.values || {}), ...readManual(data.pid, data.drug) };
    const input = (field, value, placeholder, ariaLabel) => '<input data-manual="' + field + '" aria-label="' + ariaLabel +
    '" autocomplete="off" inputmode="decimal" type="number" min="0" step="any" placeholder="' + placeholder +
    '" value="' + esc(value || '') + '" style="box-sizing:border-box;width:62px;height:28px;border:1px solid #cbd5e1;border-radius:4px;' +
    'background:#fff;color:#111827;padding:0 5px;font:600 13px/1 system-ui">';
    const select = (field, value, options, ariaLabel) => '<select data-manual="' + field + '" aria-label="' + ariaLabel +
    '" autocomplete="off" style="height:28px;border:1px solid #cbd5e1;border-radius:4px;background:#fff;color:#334155;' +
    'padding:0 3px;font:600 12px/1 system-ui">' + options.map((o) =>
    '<option value="' + o[0] + '"' + (value === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select>';
    const doseUnit = v.doseUnit || (/\b(?:ug|mcg)\s*\/\s*cat\b/i.test(data.written || '') ? 'ug/cat' :
    /\b(?:ug|mcg)\s*\/\s*kg\b/i.test(data.written || '') ? 'ug/kg' : 'mpk');
    const concentrationUnit = v.concentrationUnit || 'mg';
    const fields = [];
    if (data.dose) {
    fields.push(input('dose', v.dose, '용량', '약물 용량'));
    fields.push(select('doseUnit', doseUnit, [['mpk', 'mg/kg'], ['ug/kg', 'µg/kg'], ['ug/cat', 'µg/cat'], ['ml/kg', 'mL/kg'], ['mg', 'mg/환자']], '용량 단위'));
    }
    if (data.concentration) {
    fields.push(input('concentration', v.concentration, '역가', '역가'));
    fields.push(select('concentrationUnit', concentrationUnit, [['mg', 'mg/mL'], ['ug', 'µg/mL']], '역가 단위'));
    }
    return '<div data-manual-box data-pid="' + esc(data.pid) + '" data-drug="' + esc(data.drug) + '" data-written="' + esc(data.written) +
    '" data-weight-value="' + esc(data.weightValue || '') + '" data-dilution-ratio="' + esc(data.dilutionRatio || '') +
    '" data-instruction="' + esc(data.instruction) + '" style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;' +
    'margin-top:4px;padding:5px 6px;border-left:2px solid #94a3b8;background:#f8fafc">' +
    fields.join('') +
    '<output data-manual-result aria-live="polite" style="display:flex;align-items:baseline;gap:5px;flex-wrap:wrap;color:#0f766e">' +
    '<strong data-manual-volume style="font-size:14px">입력 필요</strong><span data-manual-basis style="font-size:11px;font-weight:500;color:#64748b"></span></output></div>';
    };
    const toHtml = (s) => esc(s)
    .split('\uE00A').join('<span style="background:#fef3c7;color:#92400e;padding:0 3px;border-radius:2px">').split('\uE00B').join('</span>')
    .replace(/\n/g, '<br>')
    .split(M0).join('<strong class="vsp-volume" style="font-size:16px">').split(M1).join('</strong>')
    .split(S0).join('<span class="vsp-dose-basis" style="font-size:12px;color:#64748b">').split(S1).join('</span>')
    .split(U0).join('<u style="font-weight:800">').split(U1).join('</u>')
    .split(E0).join('<strong style="font-weight:800;text-decoration:underline;text-decoration-thickness:2px;text-underline-offset:2px">')
    .split(E1).join('</strong>')
    .split(O0).join('<span style="color:#b45309;font-weight:800">').split(O1).join('</span>')
    .split(X0).join('<span style="color:#b42318;font-weight:600;text-decoration:line-through;text-decoration-thickness:2px">').split(X1).join('</span>')
    .split(G0).join('<span style="display:inline-block;white-space:nowrap;padding:0 4px;border:1px solid #9ca3af;border-radius:3px;background:#f9fafb;color:#4b5563;font-weight:700">')
    .split(G1).join('</span>')
    .split(A0).join('<span style="display:inline-block;white-space:nowrap;padding:0 5px;border:1px solid #93c5fd;border-radius:3px;background:#eff6ff;color:#1d4ed8;font-size:12px;font-weight:800;vertical-align:1px">').split(A1).join('</span>')
    .split(D0).join('<span style="display:inline-block;white-space:nowrap;padding:0 5px;border:1px solid #fca5a5;border-radius:3px;background:#fef2f2;color:#b42318;font-size:12px;font-weight:800;vertical-align:1px">').split(D1).join('</span>')
    .split(B0).join('<span style="color:#9f1239;text-decoration:line-through;text-decoration-thickness:1.5px">').split(B1).join('</span>')
    .split(Q0).join('<span style="font-size:13px;color:#b45309;font-weight:700">').split(Q1).join('</span>')
    .split(P0).join('<span class="vsp-time-drawn" title="이미 뽑음" style="color:#9ca3af;font-weight:500">✓').split(P1).join('</span>')
    .split('\uE030').join('<strong style="font-weight:750">').split('\uE031').join('</strong>')
    .replace(new RegExp(MAN0 + '(.+?)' + MAN1, 'g'), (_, encoded) => manualHtml(encoded));
    const changeBadge = (g, fallback) => Array.isArray(g.changeSummary) ? g.changeSummary.join(' · ') : (g.updated ? fallback : '');
    const asText = (sections) => sections.map((s) =>
    s.heading + (s.reviewNote ? '\n' + s.reviewNote : '') + '\n' + s.groups.map((g) =>
    (g.title ? g.title + ' ' + g.cage +
    (g.status ? ' [' + g.status + ']' : '') + (changeBadge(g, '처치 업데이트') ? ' [' + changeBadge(g, '처치 업데이트') + ']' : '') +
    (g.preparedTimes ? ' [' + g.preparedTimes + ' 것만 뽑음]' : '') +
    (g.memo ? '\n  메모: ' + g.memo.replace(/\s*\n\s*/g, ' / ') : '') + '\n  ' : '  ') +
    g.body.join('\n  ') + (g.note ? '\n  ' + g.note : '')
    ).join('\n')
    ).join('\n\n')
    .split('\uE00A').join('').split('\uE00B').join('')
    .split(M0).join('**').split(M1).join('**')
    .split(S0).join('').split(S1).join('')
    .split(U0).join('**__').split(U1).join('__**')
    .split(E0).join('**__').split(E1).join('__**')
    .split(O0).join('**').split(O1).join('**')
    .split(X0).join('~~').split(X1).join('~~')
    .split(G0).join('[').split(G1).join(']')
    .split(A0).join('**[').split(A1).join(']**')
    .split(D0).join('**[').split(D1).join(']**')
    .split(B0).join('~~').split(B1).join('~~')
    .split(Q0).join('').split(Q1).join('')
    .split(P0).join('').split(P1).join('(뽑음)')
    .replace(new RegExp(MAN0 + '.+?' + MAN1, 'g'), '')
    .split('\uE030').join('**').split('\uE031').join('**');
    const patientTitleHtml = (title, previousWeight = '', manualWeightNeeded = false, manualWeight = '', pid = '') => {
    const value = String(title || '');
    const split = value.lastIndexOf(' (');
    if (split < 0 || !value.endsWith(')')) return esc(value);
    const name = value.slice(0, split);
    const info = value.slice(split + 2, -1).split(' · ');
    const weight = /^(?:- |\d+(?:\.\d+)? )kg$/i.test(info[0] || '') ? info.shift() : '';
    const meta = info.join(' · ');
    const weightChanged = previousWeight && previousWeight !== '- kg' && previousWeight !== weight;
    const weightHtml = manualWeightNeeded ?
    '<span style="display:inline-flex;align-items:center;gap:2px;vertical-align:middle">' +
    '<input data-patient-weight data-pid="' + esc(pid) + '" type="text" inputmode="decimal" autocomplete="off" placeholder="체중" aria-label="' +
    esc(name) + ' 체중(kg)' + '" value="' + esc(manualWeight || '') + '" style="box-sizing:border-box;width:40px;height:20px;border:1px solid #94a3b8;border-radius:3px;' +
    'background:#fff;color:#111827;padding:0 1px;text-align:center;font:700 12px/18px system-ui;vertical-align:middle">' +
    '<span style="font-size:12px;color:#64748b;font-weight:700;line-height:20px">kg</span></span>' : weightChanged ?
    '<span style="color:#b45309;font-size:15px;font-weight:800">' + esc(weight) + '</span>' :
    '<span style="color:#111827;font-size:15px;font-weight:800">' + esc(weight) + '</span>';
    return esc(name) + ' <span style="color:#64748b;font-size:14px;font-weight:500">(' +
    (weight ? weightHtml : '') +
    (weight && meta ? ' · ' : '') + (meta ? esc(meta) : '') + ')</span>';
    };
    const render = (sections, view = '') => {
    const injectionView = view === 'inj' || sections.some((section) => /주사/.test(section.heading || ''));
    const patientRule = injectionView ? 'padding:10px 0 4px;border-bottom:2px solid #94a3b8;' :
    'padding:10px 0 8px;border-bottom:1px solid #e5e7eb;';
    const shownManualWeights = new Set();
    const shownMemos = new Set();
    return sections.map((s) =>
    '<h2 class="vsp-section-heading' + (s.warn ? ' vsp-section-warning' : '') + '" style="font-size:14px;margin:18px 0 8px;color:' + (s.warn ? '#b45309' : '#6b7280') + '">' + esc(s.heading) + '</h2>' +
    (s.groups.length ? s.groups.map((g) => {
    const showManualWeight = !!(g.manualWeightNeeded && !shownManualWeights.has(g.pid));
    if (showManualWeight) shownManualWeights.add(g.pid);
    const showMemo = typeof g.memo === 'string' && !shownMemos.has(g.pid);
    if (showMemo) shownMemos.add(g.pid);
    return '<div class="vsp-patient' + (injectionView ? ' vsp-injection-patient' : '') + (g.updated ? ' vsp-patient-updated' : '') + (g.prepared ? ' vsp-patient-ready' : '') + '" style="' + patientRule +
    (g.updated ? 'border-left:3px solid #64748b;padding-left:10px;' : '') + '">' +
    (g.title ? '<div class="vsp-patient-title" style="font-weight:700;font-size:16px;line-height:1.45">' +
    (typeof g.prepared === 'boolean' ? '<label class="vsp-patient-ready-control" title="환자 주사 준비 완료"><input type="checkbox" data-patient-ready="' + encodeURIComponent(g.pid) + '" ' +
    (g.prepared ? 'checked ' : '') + 'aria-label="' + esc(g.sortName + ' 주사 준비 완료').replace(/"/g, '&quot;') + '"></label>' : '') +
    patientTitleHtml(g.title, g.previousWeight, showManualWeight, g.manualWeight, g.pid) +
    ' <span class="vsp-cage" style="font-weight:400;color:#6b7280">' + esc(g.cage) + '</span>' +
    (g.status ? ' <span class="vsp-status vsp-status-' + (g.status === '연장' ? 'extended' : g.status === '미연장' ? 'not-extended' : 'discharged') + '" style="display:inline-block;white-space:nowrap;padding:0 5px;border-radius:3px;font-size:13px;font-weight:800;' +
    (g.status === '연장' ? 'background:#fef08a;color:#713f12' :
    g.status === '미연장' ? 'background:#f3f4f6;color:#4b5563;border:1px solid #d1d5db' :
    'background:#fef2f2;color:#b42318;border:1px solid #fecaca;text-decoration:line-through') + '">' + esc(g.status) + '</span>' : '') +
    (changeBadge(g, '변경') ? ' <span class="vsp-updated-tag" style="display:inline-block;white-space:nowrap;padding:0 5px;border:1px solid #f59e0b;border-radius:3px;background:#fffbeb;color:#92400e;font-size:12px;font-weight:800">[' + esc(changeBadge(g, '변경')) + ']</span>' : '') +
    (g.preparedTimes ? ' <b class="vsp-partial-ready" style="display:inline-block;white-space:nowrap;padding:0 6px;border:1px solid #93c5fd;border-radius:4px;background:#eff6ff;color:#1d4ed8;font-size:12px;font-weight:800;line-height:18px">' +
    esc(g.preparedTimes + ' 것만 뽑음') + '</b>' : '') + '</div>' : '') +
    (showMemo ? '<div class="vsp-memo-row" style="margin:2px 0 4px"><textarea data-patient-memo="' + encodeURIComponent(g.pid) + '" rows="1" autocomplete="off" placeholder="인계 메모" aria-label="' +
    esc(g.sortName + ' 인계 메모') + '" style="box-sizing:border-box;width:100%;min-height:32px;padding:5px 8px;border:1px solid #cbd5e1;border-radius:4px;background:#fffef5;color:#111827;font:500 14px/1.4 system-ui;resize:vertical">' +
    esc(g.memo) + '</textarea>' + (g.memoAt ? '<span class="vsp-memo-time" style="display:block;font-size:11px;color:#64748b">' + esc(g.memoAt + ' 저장') + '</span>' : '') + '</div>' : '') +
    g.body.map((b, index) => '<div class="vsp-treatment' + ((g.rowPrepared ? g.rowPrepared[index] : g.prepared) && !g.preparationChanged?.[index] ? ' vsp-treatment-prepared' : '') + '" style="padding:' + (index ? '6px' : '5px') + ' 0 ' + (injectionView ? '3px' : '5px') + ';font-size:15px;font-weight:500;line-height:1.5;' +
    (index ? 'border-top:1px solid #e5e7eb;' : '') + '"><div class="vsp-treatment-content">' + toHtml(b) + '</div>' + (g.preparationHtml?.[index] || '') + '</div>').join('') +
    (g.note ? '<div class="vsp-patient-note" style="margin-top:4px;color:#475569;font-weight:600">' + esc(g.note) + '</div>' : '') +
    '</div>';
    }).join('') : '<p style="color:#6b7280">해당 항목이 없습니다.</p>')
    ).join('');
    };
    const compareText = (a, b) => String(a || '').localeCompare(String(b || ''), 'ko', {
    numeric: true, sensitivity: 'base',
    });
    const cageRank = (cage) => {
    const value = String(cage || '').toUpperCase().replace(/\s+/g, '');
    const code = value.startsWith('ICU') ? 'ICU' : (/^[BACD]/.test(value) ? value[0] : '');
    const order = { B: 0, A: 1, ICU: 2, C: 3, D: 4 };
    return Object.prototype.hasOwnProperty.call(order, code) ? order[code] : 99;
    };
    const sortSections = (sections, mode) => sections.map((section) => ({
    ...section,
    groups: [...section.groups].sort((a, b) => {
    const byName = compareText(a.sortName || a.title, b.sortName || b.title);
    if (mode === 'name') return byName || compareText(a.sortCage || a.cage, b.sortCage || b.cage);
    return cageRank(a.sortCage || a.cage) - cageRank(b.sortCage || b.cage) ||
    compareText(a.sortCage || a.cage, b.sortCage || b.cage) || byName;
    }),
    }));
    const fixed = (value, digits = 3) => Number(value).toFixed(digits);
    const flkText = (entries) => entries.map((entry) => {
    const r = entry.result;
    return entry.name + ' (' + fixed(r.weight, 2) + ' kg)\n' +
    (entry.species === 'CAT' ? 'FK' : 'FLK') + ' · IV bag ' + r.bag + ' mL\n' +
    'Fentanyl CRI ' + fixed(r.fentanyl, 2) + ' mL\n' +
    (entry.species === 'CAT' ? '' : 'Lidocaine ' + fixed(r.lidocaine, 2) + ' mL\n') +
    'Ketamine ' + fixed(r.ketamine, 2) + ' mL\n' +
    'NS ' + fixed(r.ns, 2) + ' mL\n' +
    (entry.includeLoading ? 'Fentanyl loading ' + fixed(r.loading, 2) + ' mL\n' : '로딩 제외\n') +
    '속도 ' + r.rate.toFixed(2) + ' mL/hr · Fentanyl ' + r.ampules + ' A · bag 최대 ' + r.maxBag + ' mL';
    }).join('\n\n');
    const ampuleText = (items) => items.map((item) => item.label + ' ' + fixed(item.volume, 2) + ' mL' + (item.size ? ' → ' + item.count + '병' : '') +
    (item.unresolved ? ' · 계산 불가 ' + item.unresolved + '회' : '')).join(' · ');
    const syringeText = (snapshot) => {
    const { counts, unresolved } = syringeNeeds(snapshot);
    const parts = Object.entries(counts).filter(([, count]) => count)
    .map(([size, count]) => size + 'cc 주사기 ' + count + '개');
    if (unresolved) parts.push('용량 확인 필요 ' + unresolved + '회');
    return parts.join(' · ');
    };
    const preparationText = (snapshot) => [
    ampuleText(ampuleNeeds(snapshot)),
    syringeText(snapshot) ? '주사기 ' + syringeText(snapshot) : '',
    ].filter(Boolean).join('\n');
    const ampuleHtml = (snapshot) => {
    const items = ampuleNeeds(snapshot);
    const syringes = syringeText(snapshot);
    if (!items.length && !syringes) return '';
    return '<section id="vsp-prep-summary" style="margin:10px 0 4px;padding:10px 12px;border:1px solid #cbd5e1;border-left:3px solid #0f766e;border-radius:4px;background:#f8fafc">' +
    '<div style="font-size:12px;font-weight:800;color:#475569;margin-bottom:5px">필요 약물·주사기 · 취소/PRN 제외</div>' +
    (items.length ? '<div style="display:flex;gap:6px 12px;flex-wrap:wrap">' + items.map((item) =>
    '<span style="white-space:nowrap">' + (item.size ?
    '<strong>' + esc(item.label) + ' ' + item.count + '병</strong>' +
    '<span style="font-size:12px;color:#64748b"> (' + fixed(item.volume, 2) + '/' + item.size + ' mL)</span>' :
    '<strong>' + esc(item.label) + '</strong>' + (item.volume > 0 ? ' ' + fixed(item.volume, 2) + ' mL' : '')) +
    (item.unresolved ? '<span style="font-size:12px;color:#b45309;font-weight:700"> · ' + item.unresolved + '회 확인</span>' : '') + '</span>').join('') +
    '</div>' : '') +
    (syringes ? '<div style="display:flex;gap:6px 12px;flex-wrap:wrap;margin-top:' + (items.length ? '8px' : '0') + '">' +
    '<strong style="white-space:nowrap">주사기</strong><span>' + esc(syringes) + '</span></div>' : '') + '</section>';
    };
    const TABS = [
    { id: 'blood', label: '채혈', run: bloodwork },
    { id: 'inj', label: '주사', run: injections },
    { id: 'flk', label: 'FLK', run: flkPatients },
    { id: 'calc', label: '계산기', run: async (date) => {
    try { return await flkPatients(date); }
    catch (_) { const patients = []; patients.unavailable = true; return patients; }
    } },
    ];
    function open() {
    prunePanelStorage(0);
    const old = document.getElementById('vsp');
    if (old) old.remove();
    const box = document.createElement('div');
    box.id = 'vsp';
    box.setAttribute('style', 'position:fixed;inset:0;z-index:2147483647;background:#f3f6f5;color:#172522;' +
    'font:15px/1.5 -apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo",sans-serif;overflow:auto;' +
    '-webkit-overflow-scrolling:touch;padding:0 0 40px;font-variant-numeric:tabular-nums');
    box.innerHTML =
    '<div class="vsp-header" style="position:sticky;top:0;background:#173b36;color:#fff;padding:10px 12px;display:flex;align-items:center;gap:6px;flex-wrap:wrap">' +
    '<span class="vsp-brand">VETSYNC</span>' +
    '<nav class="vsp-tabs" aria-label="목록 선택">' + TABS.map((t) => '<button data-tab="' + t.id + '" aria-current="' + (t.id === 'blood' ? 'page' : 'false') + '" style="font:inherit;font-weight:700;padding:8px 16px;border:0;border-radius:8px;background:transparent;color:#fff">' + t.label + '</button>').join('') + '</nav>' +
    '<span class="vsp-header-spacer"></span><span class="vsp-version">2.7.12</span>' +
    '<button id="vsp-copy" class="vsp-header-action" style="font:inherit;padding:8px 14px;border:0;border-radius:8px;background:rgba(255,255,255,.12);color:#fff">복사</button>' +
    '<button id="vsp-x" class="vsp-header-action" style="font:inherit;padding:8px 14px;border:0;border-radius:8px;background:rgba(255,255,255,.12);color:#fff">닫기</button>' +
    '</div><div id="vsp-body" class="vsp-body" style="padding:0 16px"><p>불러오는 중…</p></div>';
    document.body.appendChild(box);
    const panelStyle = document.createElement('style');
    panelStyle.textContent = `
    #vsp{box-sizing:border-box!important;color:#172522!important;background:#f3f6f5!important;font-family:-apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo",sans-serif!important;line-height:1.5!important}
    #vsp *{box-sizing:border-box}
    #vsp .vsp-header{position:sticky;top:0;z-index:5;gap:9px;padding:calc(8px + env(safe-area-inset-top)) max(14px,env(safe-area-inset-right)) 9px max(14px,env(safe-area-inset-left))!important;background:#173b36!important;box-shadow:0 2px 8px rgba(14,35,31,.15)}
    #vsp .vsp-brand{font-size:11px;font-weight:800;letter-spacing:0;color:#c7ddd5;white-space:nowrap}
    #vsp .vsp-tabs{display:flex;align-items:center;gap:3px}
    #vsp [data-tab]{min-height:42px;padding:8px 14px!important;border-radius:6px!important;color:#e3efeb!important;background:transparent!important;cursor:pointer}
    #vsp [data-tab][aria-current="page"]{background:#f5f8f6!important;color:#173b36!important}
    #vsp .vsp-header-spacer{flex:1;min-width:4px}
    #vsp .vsp-version{font-size:11px;color:#c7d5d1;font-variant-numeric:tabular-nums}
    #vsp .vsp-header-action{min-height:42px;padding:7px 12px!important;border-radius:6px!important;background:rgba(255,255,255,.1)!important;color:#f5f8f6!important;cursor:pointer}
    #vsp button,#vsp input,#vsp select{font:inherit}
    #vsp #vsp-calc-patient,#vsp #vsp-calc-weight,#vsp #vsp-history-date{border:1px solid #b8c9c1;border-radius:6px;background:#fff;color:#172522;min-height:36px;padding:5px 8px}
    #vsp #vsp-calc-open{display:inline-block;padding:8px 14px;border-radius:6px;background:#173b36;color:#fff;text-decoration:none;font-weight:600}
    #vsp #vsp-history,#vsp #vsp-history-back{padding:6px 10px;border:1px solid #b8c9c1;border-radius:6px;background:#fff;color:#173b36}
    #vsp button{transition:background-color .14s ease,border-color .14s ease,color .14s ease}
    #vsp button:focus-visible,#vsp input:focus-visible,#vsp select:focus-visible{outline:3px solid #55aa98!important;outline-offset:2px}
    #vsp .vsp-body{width:min(100%,960px);margin:0 auto;padding:0 18px 28px!important;color:#172522}
    #vsp .vsp-body.vsp-flk-body{width:min(100%,680px)}
    #vsp .vsp-section-heading{margin:16px 0 6px!important;padding:0 0 5px;border-bottom:1px solid #d7e0dc;color:#53635e!important;font-size:14px!important;font-weight:700;letter-spacing:0}
    #vsp .vsp-section-warning{color:#935c17!important;border-color:#ead8b9}
    #vsp .vsp-patient{padding:8px 12px 7px!important;border:0!important;border-bottom:1px solid #d6dfdb!important;border-left:3px solid #a8b9b2!important;background:#fff;border-radius:0;margin:0 0 6px}
    #vsp .vsp-injection-patient{border-bottom:2px solid #8fa39a!important;margin-bottom:8px;padding-top:8px!important;padding-bottom:7px!important}
    #vsp .vsp-patient-updated{border-left-color:#bd7b28!important;background:#fffaf2}
    #vsp .vsp-patient-title{color:#172522;font-size:17px!important;font-weight:750!important;line-height:1.5!important;overflow-wrap:anywhere}
    #vsp .vsp-cage{display:inline-block;white-space:nowrap;font-size:14px;line-height:1.5}
    #vsp .vsp-treatment{padding:7px 0!important;color:#253632;font-size:16px!important;line-height:1.55!important;overflow-wrap:anywhere}
    #vsp .vsp-volume{font-size:20px!important;font-weight:800;line-height:1.5;color:#344e44}
    #vsp .vsp-injection-patient .vsp-patient-title{font-size:14px!important}
    #vsp .vsp-injection-patient .vsp-treatment{font-size:14px!important;padding:5px 0!important;line-height:1.5!important}
    #vsp .vsp-injection-patient .vsp-volume{font-size:14px!important;font-weight:800}
    #vsp .vsp-dose-basis{font-size:13px!important;line-height:1.65;color:#63756c!important}
    #vsp .vsp-treatment + .vsp-treatment{border-top:1px solid #e5ebe8!important}
    #vsp .vsp-patient-note{color:#53645f!important;font-size:14px;line-height:1.5}
    #vsp .vsp-status{margin-left:2px;padding:2px 7px!important;border-radius:4px!important;font-size:12px!important;vertical-align:1px}
    #vsp .vsp-status-extended{background:#f4e6a2!important;color:#5e4a12!important}
    #vsp .vsp-status-not-extended{background:#edf1ef!important;color:#53615c!important;border:1px solid #d8e0dc!important}
    #vsp .vsp-status-discharged{background:#f9e8e4!important;color:#8a3d31!important;border:1px solid #e8c9c3!important}
    #vsp .vsp-updated-tag{padding:2px 6px!important;border:1px solid #e4c38e!important;border-radius:4px!important;background:#fff2d9!important;color:#84561d!important;font-size:11px!important;vertical-align:1px}
    #vsp #vsp-prep-summary{margin:9px 0!important;padding:9px 12px!important;border:0!important;border-top:1px solid #d7e0dc!important;border-bottom:1px solid #d7e0dc!important;border-left:3px solid #527f70!important;border-radius:0!important;background:#fff!important;color:#263832;font-size:14px;line-height:1.6}
    #vsp #vsp-prep-summary > div:first-child{font-size:13px!important;margin-bottom:4px!important}
    #vsp .vsp-sortbar,#vsp .vsp-changebar,#vsp .vsp-first-check,#vsp .vsp-refresh-row{margin-left:0!important;margin-right:0!important;border-radius:4px}
    #vsp .vsp-list-controls{display:flex;flex-wrap:wrap;align-items:center;gap:8px 20px;padding:10px 0 8px;border-bottom:1px solid #dbe3df}
    #vsp .vsp-sortbar{padding:0!important;border:0!important;background:transparent;gap:8px!important}
    #vsp .vsp-sort-options{padding:2px;border:1px solid #d1dbd6!important;border-radius:6px!important;background:#fff}
    #vsp [data-sort]{min-height:36px;padding:5px 12px!important;border:0!important;border-radius:4px!important;background:transparent!important;color:#41544c!important}
    #vsp [data-sort][aria-pressed="true"]{background:#315f51!important;color:#fff!important}
    #vsp #vsp-refresh{min-height:40px;padding:6px 12px!important;border-color:#bdcbc4!important;border-radius:5px!important;color:#315f51}
    #vsp #vsp-undo-review,#vsp #vsp-redo-review{width:38px;height:40px;padding:0;border:1px solid #bdcbc4;border-radius:5px;background:#fff;color:#315f51;font-size:23px;line-height:1;cursor:pointer}
    #vsp #vsp-undo-review:disabled,#vsp #vsp-redo-review:disabled{opacity:.35;cursor:default}
    #vsp .vsp-time-filter{display:flex;align-items:center;flex-wrap:wrap;gap:6px;margin:0;color:#53635e;font-size:13px;font-weight:700;flex:1 1 100%}
    #vsp .vsp-time-chip{min-height:36px;padding:4px 10px;border:1px solid #bdcbc4;border-radius:18px;background:#fff;color:#253632;font:inherit;font-size:14px;font-weight:700;cursor:pointer}
    #vsp .vsp-time-chip[aria-pressed="true"]{background:#315f51;border-color:#315f51;color:#fff}
    #vsp .vsp-time-chip:focus-visible{outline:2px solid #315f51;outline-offset:2px}
    #vsp .vsp-time-filter select{min-height:40px;padding:6px 30px 6px 10px;border:1px solid #bdcbc4;border-radius:5px;background:#fff;color:#253632;font:inherit;font-size:16px}
    #vsp .vsp-injection-patient .vsp-treatment{display:flex;align-items:center;flex-wrap:wrap;gap:2px 12px}
    #vsp .vsp-treatment-content{min-width:0;flex:1 1 210px}
    #vsp .vsp-ready-row{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:2px 8px;margin-left:auto;max-width:100%}
    #vsp .vsp-treatment-prepared > .vsp-treatment-content{opacity:.55}
    #vsp .vsp-patient-ready:not(.vsp-patient-updated){background:#edf1ef;border-left-color:#c6d1cb!important}
    #vsp .vsp-patient-ready:not(.vsp-patient-updated) .vsp-patient-title{color:#64746c}
    #vsp .vsp-patient-ready-control{display:inline-flex;align-items:center;justify-content:center;vertical-align:middle;width:32px;height:36px;margin-right:4px;cursor:pointer}
    #vsp .vsp-patient-ready-control input{appearance:none;-webkit-appearance:none;width:19px;height:19px;position:relative;border:1px solid #8da297;border-radius:3px;background:#fff;margin:0;cursor:pointer}
    #vsp .vsp-patient-ready-control input:checked:after{content:"";position:absolute;left:5px;top:2px;width:5px;height:9px;border:solid #315f51;border-width:0 2px 2px 0;transform:rotate(45deg)}
    #vsp .vsp-ready-slot{display:flex;align-items:center;flex-wrap:wrap;gap:5px 8px;max-width:100%;font-size:13px;line-height:1.6;color:#53635e}
    #vsp .vsp-ready-slot label{display:flex;align-items:center;gap:6px;min-height:40px;cursor:pointer;white-space:nowrap}
    #vsp .vsp-ready-slot input{appearance:none;-webkit-appearance:none;width:18px;height:18px;flex:none;position:relative;border:1px solid #a9b8b0;border-radius:3px;background:#fff;margin:0}
    #vsp .vsp-ready-slot input:checked:after{content:"";position:absolute;left:5px;top:2px;width:5px;height:9px;border:solid #315f51;border-width:0 2px 2px 0;transform:rotate(45deg)}
    #vsp .vsp-ready-slot input:disabled{opacity:.4;cursor:default}
    #vsp .vsp-ready-changed{color:#84561d}
    #vsp .vsp-ready-changed:not(.vsp-ready-prepared) .vsp-change-prepared-control{color:#945b18}
    #vsp .vsp-ready-changed:not(.vsp-ready-prepared) input{border-color:#bd7b28;background:#fff8e9}
    #vsp .vsp-ready-prepared{color:#5e7067}
    #vsp .vsp-change-prepared-control{color:#315f51;font-size:12px;font-weight:600}
    #vsp .vsp-change-actions{display:inline-flex;align-items:center;gap:8px;margin-left:auto}
    #vsp .vsp-ready-slot button{min-height:40px;border:1px solid #e4c38e;border-radius:4px;padding:4px 8px;background:#fff;color:#84561d;font:inherit}
    #vsp .vsp-ready-slot input:focus-visible,#vsp .vsp-ready-slot button:focus-visible,#vsp #vsp-time:focus-visible{outline:2px solid #315f51;outline-offset:3px}
    #vsp .vsp-first-check{padding:6px 10px!important;border:0!important;background:#eef4f0!important;color:#3e6654!important;font-size:13px;line-height:1.5}
    #vsp .vsp-changebar{padding:5px 10px!important;border:0!important;border-left:2px solid #bd7b28!important;background:#fff8eb!important;font-size:14px}
    #vsp #vsp-accept{min-height:40px;padding:7px 12px!important;border-color:#91aa9d!important;border-radius:5px!important;color:#315f51}
    #vsp .vsp-flk-form{margin:0 0 12px!important;padding:12px!important;border:1px solid #d5dfda!important;border-radius:5px!important;background:#fff!important}
    #vsp .vsp-flk-patient-picker{display:grid;gap:5px;min-width:0;margin-bottom:12px;color:#52635d;font-size:12px;font-weight:750}
    #vsp .vsp-flk-patient-picker select{width:100%;height:44px;padding:0 11px;border:1px solid #bdcbc4;border-radius:5px;background:#fff;color:#172522;font-size:16px}
    #vsp .vsp-flk-picker-row{display:grid;grid-template-columns:minmax(0,1fr) 112px;gap:8px}
    #vsp #vsp-flk-species{font-size:14px;padding:0 6px}
    #vsp .vsp-flk-mode-badge{display:inline-block;margin-left:5px;color:#315f51;font-size:12px;font-weight:700}
    #vsp .vsp-flk-loading-check{display:flex;align-items:center;gap:5px;height:36px;box-sizing:border-box;padding:0 2px;color:#364a43;font-size:12px;font-weight:600;white-space:nowrap;cursor:pointer}
    #vsp .vsp-flk-loading-check input{appearance:none;-webkit-appearance:none;position:relative;display:inline-grid;place-content:center;width:19px;height:19px;flex:none;margin:0;border:1px solid #a9b8b0;border-radius:4px;background:#fff!important;cursor:pointer}
    #vsp .vsp-flk-loading-check input:checked{border-color:#557968!important;background:#fff!important}
    #vsp .vsp-flk-loading-check input:checked:after{content:"";display:block;width:5px;height:9px;margin-top:-2px;border:solid #315f51;border-width:0 2px 2px 0;transform:rotate(45deg)}
    #vsp .vsp-flk-entry-row{display:grid;grid-template-columns:minmax(0,1fr) 92px 68px;align-items:end;gap:9px}
    #vsp .vsp-flk-entry-row label{color:#52635d;font-size:12px;font-weight:750}
    #vsp .vsp-flk-entry-row input{display:block;width:100%;height:44px;margin-top:5px;padding:0 10px;border:1px solid #bdcbc4;border-radius:5px;background:#fff;color:#172522;font-size:16px}
    #vsp .vsp-flk-entry-row input#vsp-flk-weight{text-align:center;font-weight:750}
    #vsp #vsp-flk-add{height:44px;border:0;border-radius:5px;background:#315f51;color:#fff;font-weight:750;cursor:pointer}
    #vsp #vsp-flk-add:hover{background:#234d40}
    #vsp #vsp-flk-error{min-height:0!important;margin-top:7px!important;color:#9b3d32!important}
    #vsp .vsp-flk-result{margin:0;padding:14px 0 16px;border-bottom:1px solid #a5b8ae}
    #vsp .vsp-flk-result-title{display:flex;align-items:center;gap:10px;margin-bottom:10px;color:#172522}
    #vsp .vsp-flk-result-title > strong{min-width:0;overflow-wrap:anywhere;line-height:1.5}
    #vsp .vsp-flk-patient-weight{display:inline-block;margin-left:6px;font-size:12px;line-height:1.4;color:#64748b;font-weight:500;white-space:nowrap}
    #vsp .vsp-flk-remove{order:3;flex:none;margin-left:auto;width:24px;height:36px;padding:0;border:0;background:transparent;color:#83918b;font-size:20px;cursor:pointer}
    #vsp .vsp-flk-controls{order:2;display:flex;flex:none;align-items:center;gap:6px;margin:0}
    #vsp .vsp-flk-bag{margin:0 0 2px;padding:8px 10px!important;border:0;border-bottom:1px solid #d4dfd9!important;border-radius:4px;background:#eaf0ed!important}
    #vsp .vsp-flk-bag-label{display:flex;align-items:center;gap:8px;font-size:14px;color:#33443e;flex-wrap:wrap}
    #vsp .vsp-flk-bag-limit{display:inline-flex;align-items:center;gap:4px;font-size:11px;font-weight:400;color:#63756c}
    #vsp .vsp-flk-bag-limit select{height:28px;border:1px solid #c3d0c9;border-radius:4px;background:#fff;color:#41584d;font-size:12px;padding:0 3px}
    #vsp .vsp-flk-value-row{padding:7px 3px!important;border-color:#e2e9e6!important}
    #vsp .vsp-flk-value-row strong{color:#33443e!important;font-size:16px!important;font-weight:650;font-variant-numeric:tabular-nums}
    #vsp .vsp-flk-volume-unit{margin-left:4px;font-size:12px;color:#63756c;font-weight:400}
    #vsp .vsp-flk-setting{display:flex;align-items:center;gap:4px;box-sizing:border-box;height:36px;min-width:0;padding:0 6px;border:1px solid #bdcbc4;border-radius:4px;background:#fff;font-size:12px;color:#53635e;white-space:nowrap}
    #vsp .vsp-flk-setting-unit{font-size:11px;font-weight:400}
    #vsp .vsp-flk-setting-short{display:none}
    #vsp .vsp-flk-setting input,#vsp .vsp-flk-setting select{width:50px;min-width:0;height:34px;box-sizing:border-box;padding:0 2px;text-align:center;border:0;border-radius:0;background:transparent;color:#315f51;font-size:14px;font-weight:700}
    #vsp .vsp-flk-stepper input{appearance:textfield;-moz-appearance:textfield;width:24px;padding:0}
    #vsp .vsp-flk-stepper input::-webkit-inner-spin-button,#vsp .vsp-flk-stepper input::-webkit-outer-spin-button{-webkit-appearance:none;margin:0}
    #vsp .vsp-flk-stepper{display:grid;grid-template-columns:18px 24px 18px;align-items:center;height:34px;box-sizing:border-box;overflow:hidden}
    #vsp .vsp-flk-stepper button{width:18px;height:34px;padding:0;border:0;background:transparent;color:#315f51;font-size:18px;cursor:pointer}
    #vsp .vsp-flk-stepper button:disabled{opacity:.35;cursor:default}
    #vsp #vsp-concentration-toggle,#vsp .vsp-stock-settings button{min-height:40px;padding:6px 10px;border:1px solid #bdcbc4;border-radius:4px;background:#fff;color:#315f51;font-size:13px;cursor:pointer}
    #vsp .vsp-stock-settings{display:flex;align-items:end;flex-wrap:wrap;gap:8px;padding:10px 0;border-top:1px solid #d7e0dc;border-bottom:1px solid #d7e0dc}
    #vsp .vsp-stock-settings label{display:grid;gap:4px;min-width:0;font-size:12px;color:#53635e}
    #vsp .vsp-stock-settings label:first-child{flex:1 1 180px}
    #vsp .vsp-stock-settings input,#vsp .vsp-stock-settings select{min-height:40px;box-sizing:border-box;max-width:100%;border:1px solid #bdcbc4;border-radius:4px;background:#fff;padding:4px 7px;color:#253632;font-size:16px}
    #vsp #vsp-stock-value{width:90px;text-align:center}
    #vsp .vsp-stock-state{font-size:12px;color:#63756c}
    #vsp #vsp-stock-error{width:100%;color:#9b3d32;font-size:13px}
    /* 정돈: 이름이 가장 크고, 체중·번호·품종은 한 단계 작게 같은 크기로 맞춘다 */
    #vsp .vsp-patient-title{display:flex;align-items:center;flex-wrap:wrap;gap:2px 6px;font-size:16px!important;letter-spacing:-.01em}
    #vsp .vsp-injection-patient .vsp-patient-title{font-size:16px!important}
    #vsp .vsp-patient-title > span:not(.vsp-cage):not(.vsp-status):not(.vsp-updated-tag){font-size:13px!important;font-weight:500!important;color:#64746c!important;letter-spacing:0}
    #vsp .vsp-patient-title > span:not(.vsp-cage):not(.vsp-status):not(.vsp-updated-tag) span{font-size:inherit!important}
    #vsp .vsp-patient-title > span:not(.vsp-cage):not(.vsp-status):not(.vsp-updated-tag) span[style*="font-weight:800"]{font-weight:700!important;color:#172522!important}
    #vsp .vsp-patient-title > span:not(.vsp-cage):not(.vsp-status):not(.vsp-updated-tag) span[style*="#b45309"]{color:#b45309!important}
    #vsp .vsp-cage{font-size:13px!important;color:#64746c!important}
    #vsp .vsp-status,#vsp .vsp-updated-tag{line-height:18px!important;padding:0 6px!important;vertical-align:0!important;font-size:11.5px!important;font-weight:700!important}
    #vsp .vsp-patient-ready-control{width:24px;height:32px;margin:0 2px 0 -2px}
    #vsp .vsp-injection-patient .vsp-treatment{font-size:14.5px!important;letter-spacing:-.005em}
    #vsp .vsp-section-heading{font-size:13px!important;letter-spacing:.01em}
    /* 정돈: 목록 위 버튼들의 높이와 글자 크기를 하나로 맞춘다 */
    #vsp #vsp-refresh,#vsp #vsp-history,#vsp #vsp-history-back,#vsp #vsp-concentration-toggle,#vsp #vsp-accept{height:38px;min-height:38px!important;padding:0 12px!important;font-size:14px!important;font-weight:600;line-height:1;display:inline-flex;align-items:center;border:1px solid #bdcbc4!important;border-radius:6px!important;background:#fff!important;color:#315f51!important;vertical-align:middle}
    #vsp #vsp-undo-review,#vsp #vsp-redo-review{width:38px;height:38px;font-size:20px;border-radius:6px;vertical-align:middle}
    #vsp [data-sort]{min-height:32px;font-size:14px!important}
    #vsp .vsp-time-filter select{min-height:38px}
    @media(max-width:520px){
    #vsp .vsp-header{gap:5px;padding-left:10px!important;padding-right:10px!important}
    #vsp .vsp-brand{display:none}
    #vsp .vsp-tabs{gap:1px}
    #vsp [data-tab]{padding:7px 11px!important}
    #vsp .vsp-header-action{padding:6px 9px!important}
    #vsp .vsp-version{display:none}
    #vsp .vsp-body{padding-left:10px!important;padding-right:10px!important}
    #vsp .vsp-list-controls{gap:8px 14px}
    #vsp .vsp-time-filter select{max-width:144px;padding-right:20px;min-height:36px;font-size:14px}
    #vsp .vsp-flk-form{padding:11px!important}
    #vsp .vsp-flk-entry-row{grid-template-columns:minmax(0,1fr) 76px 60px;gap:6px}
    #vsp .vsp-flk-result-title{gap:3px}
    #vsp .vsp-flk-result-title > strong{flex:1;font-size:14px!important;line-height:1.4}
    #vsp .vsp-flk-patient-weight{display:block;margin:0;font-size:11px;white-space:normal}
    #vsp .vsp-flk-remove{width:18px;height:32px;font-size:18px;margin:0}
    #vsp .vsp-flk-controls{gap:3px}
    #vsp .vsp-flk-loading-check{height:32px;padding:0;font-size:11px;gap:3px}
    #vsp .vsp-flk-loading-check input{width:16px;height:16px}
    #vsp .vsp-flk-setting{height:32px;padding:0 3px;font-size:11px;gap:2px}
    #vsp .vsp-flk-setting-name{display:none}
    #vsp .vsp-flk-setting-short{display:inline}
    #vsp .vsp-flk-setting-unit{font-size:10px}
    #vsp .vsp-flk-setting select{width:48px;height:30px;font-size:14px;padding:0}
    #vsp .vsp-flk-stepper{height:30px;grid-template-columns:16px 20px 16px}
    #vsp .vsp-flk-stepper input{width:20px}
    #vsp .vsp-flk-stepper input,#vsp .vsp-flk-stepper button{height:30px;font-size:14px}
    #vsp .vsp-flk-stepper button{width:16px;font-size:16px}
    #vsp .vsp-patient{padding-left:9px!important;padding-right:8px!important}
    }
    @media(max-width:360px){
    #vsp .vsp-flk-entry-row{grid-template-columns:minmax(0,1fr) 72px}
    #vsp #vsp-flk-add{grid-column:1/-1;width:100%}
    }
    `;
    box.appendChild(panelStyle);
    let text = '';
    let requestId = 0;
    let sortMode = 'name';
    let selectedInjectionTimes = [];
    let concentrationOpen = false;
    let concentrationDrug = 'SAM';
    const flkStateKey = 'vetsync-flk-state-v1';
    const todayKey = ymd(new Date());
    let savedFlkState = null;
    try {
    const saved = JSON.parse(localStorage.getItem(flkStateKey) || 'null');
    if (saved?.date === todayKey) savedFlkState = saved;
    } catch (_) { /* 저장값이 손상되어도 FLK를 새로 쓸 수 있다. */ }
    const legacyFlkIncludeLoading = savedFlkState?.includeLoading !== false;
    let flkDraft = savedFlkState?.draft && typeof savedFlkState.draft === 'object' ?
    { pid: String(savedFlkState.draft.pid || ''), name: String(savedFlkState.draft.name || ''), weight: String(savedFlkState.draft.weight || ''), species: savedFlkState.draft.species || 'DOG' } :
    { pid: '', name: '', weight: '', species: 'DOG' };
    const flkEntries = (Array.isArray(savedFlkState?.entries) ? savedFlkState.entries : [])
    .filter((entry) => entry && typeof entry.name === 'string' && Number.isFinite(Number(entry.weight)) && Number(entry.weight) > 0)
    .map((entry) => {
    const includeLoading = typeof entry.includeLoading === 'boolean' ? entry.includeLoading : legacyFlkIncludeLoading;
    const ampules = Number.isInteger(entry.ampules) && entry.ampules > 0 ? entry.ampules : 1;
    const maxBag = [100, 150].includes(entry.maxBag) ? entry.maxBag : ampules > 1 ? 150 : 100;
    const species = entry.species === 'CAT' ? 'CAT' : 'DOG';
    return { name: entry.name, pid: entry.pid || '', species, includeLoading, ampules, maxBag,
    result: calculateFlk(Number(entry.weight), includeLoading, ampules, entry.rate ?? null, maxBag, species) || calculateFlk(Number(entry.weight), includeLoading, ampules, null, maxBag, species) };
    }).filter((entry) => entry.result);
    const saveFlkState = () => {
    storageSet(flkStateKey, JSON.stringify({
    date: todayKey,
    entries: flkEntries.map((entry) => ({ name: entry.name, weight: entry.result.weight, includeLoading: entry.includeLoading,
    ampules: entry.ampules, rate: entry.result.rate, maxBag: entry.maxBag, species: entry.species, pid: entry.pid })),
    draft: flkDraft,
    }));
    };
    const refreshInjectionComparison = (sections) => {
    const compared = compareSnapshot(sections.snapshot, sections.previousSnapshot, sections.states || {});
    sections[0].groups = compared.normal;
    const conditionalIndex = sections.findIndex((section) => section.heading === '조건부');
    if (compared.cond.length) {
    if (conditionalIndex >= 0) sections[conditionalIndex].groups = compared.cond;
    else sections.push({ heading: '조건부', groups: compared.cond });
    } else if (conditionalIndex >= 0) {
    sections.splice(conditionalIndex, 1);
    }
    sections.changeCount = compared.changes;
    sections.changeKinds = compared.changeKinds;
    sections[0].reviewNote = sections.firstCheck ? '현재 확인 ' + checkedTime(sections.snapshot.checkedAt) :
    '이전 확인 ' + checkedTime(sections.previousSnapshot.checkedAt) + ' → 현재 확인 ' + checkedTime(sections.snapshot.checkedAt);
    };
    const refreshLocalInjectionPatient = (sections, pid) => {
    if (!sections || !sections.snapshot || !sections.snapshot.patients || !sections.snapshot.patients[pid]) return false;
    recalculatePatient(sections.snapshot.patients[pid]);
    refreshInjectionComparison(sections);
    return true;
    };
    const paintFlk = (patients) => {
    const body = box.querySelector('#vsp-body');
    if (!body) return;
    body.classList.add('vsp-flk-body');
    text = flkText(flkEntries);
    const options = ['<option value="">입원환자 선택</option>'].concat(patients.map((patient, index) =>
    '<option value="' + index + '"' + (String(patient.pid) === flkDraft.pid ? ' selected' : '') + '>' + esc(patient.name + ' · ' + patient.cage +
    (patient.weight ? ' · ' + patient.weight : ' · 체중 미입력')) + '</option>')).join('');
    const results = flkEntries.length ? flkEntries.map((entry, index) => {
    const r = entry.result;
    const rates = [];
    for (let rate = r.minimumRate; rate <= r.maximumRate; rate += 0.5) {
    if (calculateFlk(r.weight, entry.includeLoading, entry.ampules, rate, entry.maxBag, entry.species)) rates.push(rate);
    }
    const stepper = (field, value, min, step, label) => '<span class="vsp-flk-stepper">' +
    '<button data-flk-step="' + field + '" data-index="' + index + '" data-direction="-1" aria-label="' + esc(entry.name + ' ' + label + ' 줄이기') + '"' + (value <= min ? ' disabled' : '') + '>-</button>' +
    '<input type="number" data-flk-' + field + '="' + index + '" aria-label="' + esc(entry.name + ' ' + label) + '" min="' + min + '" step="' + step + '" value="' + value + '">' +
    '<button data-flk-step="' + field + '" data-index="' + index + '" data-direction="1" aria-label="' + esc(entry.name + ' ' + label + ' 늘리기') + '">+</button></span>';
    const resultRow = (label, value) => '<div class="vsp-flk-value-row" style="display:grid;grid-template-columns:minmax(130px,1fr) auto;align-items:baseline;gap:16px;padding:5px 0;border-bottom:1px solid #e2e8f0">' +
    '<span style="font-size:14px;color:#475569">' + label + '</span><strong style="white-space:nowrap">' + fixed(value, 2) + '<span class="vsp-flk-volume-unit"> mL</span></strong></div>';
    return '<article class="vsp-flk-result">' +
    '<div class="vsp-flk-result-title"><strong style="font-size:16px">' + esc(entry.name) +
    (entry.species === 'CAT' ? '<span class="vsp-flk-mode-badge">FK</span>' : '') +
    '<span class="vsp-flk-patient-weight">(' + fixed(r.weight, 2) + ' kg)</span></strong>' +
    '<button class="vsp-flk-remove" data-flk-remove="' + index + '" aria-label="' + esc(entry.name) + ' 삭제" title="삭제">×</button>' +
    '<div class="vsp-flk-controls">' +
    '<label class="vsp-flk-loading-check"><input data-flk-loading="' + index + '" type="checkbox"' + (!entry.includeLoading ? ' checked' : '') + '><span>로딩 제외</span></label>' +
    '<label class="vsp-flk-setting vsp-flk-rate-control"><span class="vsp-flk-setting-name">속도</span><select data-flk-rate="' + index + '" aria-label="' + esc(entry.name + ' FLK 속도') + '">' +
    rates.map((rate) => '<option value="' + rate + '"' + (rate === r.rate ? ' selected' : '') + '>' + rate.toFixed(1) + '</option>').join('') + '</select><span class="vsp-flk-setting-unit">mL/hr</span></label>' +
    '<div class="vsp-flk-setting vsp-flk-ampule-control" title="Fentanyl 앰플 수"><span class="vsp-flk-setting-name">Fentanyl</span><span class="vsp-flk-setting-short" aria-hidden="true">F</span>' + stepper('ampules', entry.ampules, 1, 1, 'Fentanyl 앰플 수') + '<span class="vsp-flk-setting-unit">A</span></div></div></div>' +
    '<div style="margin-top:2px"><div class="vsp-flk-bag" style="display:grid;grid-template-columns:minmax(130px,1fr) auto;align-items:baseline;gap:16px;padding:8px;background:#f1f5f9;border-bottom:2px solid #94a3b8">' +
    '<div class="vsp-flk-bag-label"><strong>IV bag</strong><label class="vsp-flk-bag-limit">최대 <select data-flk-max-bag="' + index + '" aria-label="' + esc(entry.name + ' FLK bag 최대 부피') + '">' +
    [100, 150].map((size) => '<option value="' + size + '"' + (size === entry.maxBag ? ' selected' : '') + '>' + size + ' mL</option>').join('') +
    '</select></label></div><strong style="font-size:18px;color:#111827;white-space:nowrap">' + r.bag + ' mL</strong></div>' +
    resultRow('Fentanyl CRI', r.fentanyl) + (entry.species === 'CAT' ? '' : resultRow('Lidocaine', r.lidocaine)) +
    resultRow('Ketamine', r.ketamine) + resultRow('NS', r.ns) +
    (entry.includeLoading ? resultRow('Fentanyl loading', r.loading) : '') + '</div>' +
    '<div data-flk-error="' + index + '" role="alert" style="color:#9b3d32;font-size:13px"></div></article>';
    }).join('') : '<p style="color:#64748b;margin-top:18px">환자를 선택하거나 이름과 체중을 입력해 추가하세요.</p>';
    body.innerHTML = '<section class="vsp-flk-form">' +
    '<div class="vsp-flk-picker-row">' +
    '<label class="vsp-flk-patient-picker" for="vsp-flk-patient"><span>입원환자 불러오기</span>' +
    '<select id="vsp-flk-patient">' + options + '</select></label>' +
    '<label class="vsp-flk-patient-picker" for="vsp-flk-species"><span>동물종</span><select id="vsp-flk-species">' +
    '<option value="">종 선택</option>' + [['DOG','개 · FLK'],['CAT','고양이 · FK']].map(([value,label]) =>
    '<option value="' + value + '"' + (value === flkDraft.species ? ' selected' : '') + '>' + label + '</option>').join('') + '</select></label></div>' +
    '<div class="vsp-flk-entry-row">' +
    '<label style="font-size:13px;font-weight:700;color:#64748b">환자 이름<input id="vsp-flk-name" autocomplete="off" value="' + esc(flkDraft.name) + '" style="box-sizing:border-box;width:100%;height:44px;margin-top:4px;border:1px solid #94a3b8;border-radius:5px;padding:0 10px;font:inherit;font-size:16px" /></label>' +
    '<label style="font-size:13px;font-weight:700;color:#64748b">체중 kg<input id="vsp-flk-weight" inputmode="decimal" value="' + esc(flkDraft.weight) + '" style="box-sizing:border-box;width:100%;height:44px;margin-top:4px;border:1px solid #94a3b8;border-radius:5px;padding:0 6px;text-align:center;font:inherit;font-size:16px;font-weight:700" /></label>' +
    '<button id="vsp-flk-add" style="align-self:end;height:44px;border:0;border-radius:5px;background:#0f766e;color:#fff;font:inherit;font-size:15px;font-weight:800">추가</button></div>' +
    '<div id="vsp-flk-error" role="alert"></div></section>' + results;
    const select = body.querySelector('#vsp-flk-patient');
    const nameInput = body.querySelector('#vsp-flk-name');
    const weightInput = body.querySelector('#vsp-flk-weight');
    const speciesInput = body.querySelector('#vsp-flk-species');
    const error = body.querySelector('#vsp-flk-error');
    const saveDraft = () => {
    flkDraft = { pid: select.value === '' ? '' : String(patients[Number(select.value)]?.pid || ''),
    name: nameInput.value, weight: weightInput.value, species: speciesInput.value };
    saveFlkState();
    };
    nameInput.addEventListener('input', saveDraft);
    weightInput.addEventListener('input', saveDraft);
    speciesInput.onchange = saveDraft;
    select.onchange = () => {
    const patient = select.value === '' ? null : patients[Number(select.value)];
    nameInput.value = patient?.name || '';
    weightInput.value = patient?.weight ? patient.weight.replace(/\s*kg$/i, '') : '';
    speciesInput.value = patient ? (['DOG','CAT'].includes(patient.species) ? patient.species : '') : flkDraft.species;
    flkDraft = { pid: patient?.pid ? String(patient.pid) : '', name: nameInput.value, weight: weightInput.value, species: speciesInput.value };
    saveFlkState();
    error.textContent = patient && !patient.weight ? '체중을 직접 입력하세요.' : '';
    };
    body.querySelector('#vsp-flk-add').onclick = () => {
    const name = nameInput.value.trim();
    const weight = Number(weightInput.value);
    const includeLoading = true;
    const species = speciesInput.value;
    const result = calculateFlk(weight, includeLoading, 1, null, 100, species);
    if (!name) { error.textContent = '환자 이름을 입력하세요.'; nameInput.focus(); return; }
    if (!['DOG','CAT'].includes(species)) { error.textContent = '동물종을 선택하세요.'; speciesInput.focus(); return; }
    if (!result) { error.textContent = '체중은 0보다 크고 250 kg 미만으로 입력하세요.'; weightInput.focus(); return; }
    flkEntries.push({ name, result, includeLoading, ampules: 1, maxBag: 100, species, pid: flkDraft.pid });
    flkDraft = { pid: '', name: '', weight: '', species };
    saveFlkState();
    paintFlk(patients);
    };
    body.querySelectorAll('[data-flk-loading]').forEach((checkbox) => {
    checkbox.onchange = () => {
    const entry = flkEntries[Number(checkbox.dataset.flkLoading)];
    if (!entry) return;
    const includeLoading = !checkbox.checked;
    const result = calculateFlk(entry.result.weight, includeLoading, entry.ampules, entry.result.rate, entry.maxBag, entry.species) ||
    calculateFlk(entry.result.weight, includeLoading, entry.ampules, null, entry.maxBag, entry.species);
    if (!result) { checkbox.checked = !entry.includeLoading; return; }
    entry.includeLoading = includeLoading;
    entry.result = result;
    saveFlkState();
    paintFlk(patients);
    };
    });
    body.querySelectorAll('[data-flk-rate],[data-flk-ampules]').forEach((input) => {
    input.onchange = () => {
    const rateControl = input.hasAttribute('data-flk-rate');
    const index = Number(rateControl ? input.dataset.flkRate : input.dataset.flkAmpules);
    const entry = flkEntries[index];
    const ampules = rateControl ? entry.ampules : Number(input.value);
    const rate = rateControl ? Number(input.value) : entry.result.rate;
    const result = calculateFlk(entry.result.weight, entry.includeLoading, ampules, rate, entry.maxBag, entry.species) ||
    (!rateControl ? calculateFlk(entry.result.weight, entry.includeLoading, ampules, null, entry.maxBag, entry.species) : null);
    if (!result) {
    body.querySelector('[data-flk-error="' + index + '"]').textContent = rateControl ?
    '펜타닐 사용량을 유지할 수 있는 속도를 선택하세요.' : '앰플 수는 1 이상의 정수이며 로딩 용량보다 커야 합니다.';
    input.value = rateControl ? entry.result.rate : entry.ampules;
    return;
    }
    entry.ampules = ampules;
    entry.result = result;
    saveFlkState();
    paintFlk(patients);
    };
    });
    body.querySelectorAll('[data-flk-max-bag]').forEach((select) => {
    select.onchange = () => {
    const entry = flkEntries[Number(select.dataset.flkMaxBag)];
    const maxBag = Number(select.value);
    const result = calculateFlk(entry.result.weight, entry.includeLoading, entry.ampules, entry.result.rate, maxBag, entry.species) ||
    calculateFlk(entry.result.weight, entry.includeLoading, entry.ampules, null, maxBag, entry.species);
    if (!result) return;
    entry.maxBag = maxBag;
    entry.result = result;
    saveFlkState();
    paintFlk(patients);
    };
    });
    body.querySelectorAll('[data-flk-step]').forEach((button) => {
    button.onclick = () => {
    const input = body.querySelector('[data-flk-' + button.dataset.flkStep + '="' + button.dataset.index + '"]');
    input.value = Number(input.value) + Number(input.step) * Number(button.dataset.direction);
    input.onchange();
    };
    });
    body.querySelectorAll('[data-flk-remove]').forEach((button) => {
    button.onclick = () => { flkEntries.splice(Number(button.dataset.flkRemove), 1); saveFlkState(); paintFlk(patients); };
    });
    };
    const paintCalculator = (patients) => {
    const body = box.querySelector('#vsp-body');
    body.classList.remove('vsp-flk-body');
    body.innerHTML = '<section style="padding:10px 0">' +
    '<label>입원환자 <select id="vsp-calc-patient" style="width:100%;font:inherit;padding:8px"><option value="">수동 입력</option>' +
    patients.map((p, i) => '<option value="' + i + '">' + esc(p.name + ' · #' + p.code + ' · ' + (p.weight || '체중 없음')) + '</option>').join('') + '</select></label>' +
    (patients.unavailable ? '<p>환자 목록을 불러오지 못했습니다. 체중을 직접 입력해주세요.</p>' : '') +
    '<iframe id="vsp-calculator-frame" title="약물 용량 계산기" style="display:block;width:100%;height:max(540px,calc(100dvh - 180px));border:0;margin-top:10px"></iframe></section>';
    const prefix = 'vetsync-calculator:' + currentHospitalId() + ':';
    const calculator = mountCalculator(body.querySelector('#vsp-calculator-frame'), {
    getItem: (key) => localStorage.getItem(prefix + key),
    setItem: (key, value) => { if (!storageSet(prefix + key, String(value))) throw new Error('저장 공간 부족'); },
    removeItem: (key) => localStorage.removeItem(prefix + key),
    });
    body.querySelector('#vsp-calc-patient').onchange = (event) => {
    const p = patients[event.target.value];
    calculator.setWeight(p ? (readPatientWeight(p.pid) || parseFloat(p.weight) || '') : '');
    };
    const doc = body.querySelector('#vsp-calculator-frame').contentDocument;
    ['input','change','click'].forEach((event) => doc.addEventListener(event, () => { text = calculator.text(); }));
    text = calculator.text();
    };
    const paintPreparationHistory = (date) => {
    const body = box.querySelector('#vsp-body');
    const records = loadPreparationArchive(date);
    const rows = Object.values(records).filter((r) => r && r.item && r.time && !r.inactive && !r.time.cancelled);
    rows.sort((a, b) => compareText(a.patient.name, b.patient.name) || a.time.order - b.time.order);
    text = date + ' 준비 기록\n' + rows.map((r) => r.patient.name + ' · ' + r.item.drug + ' · ' + plainTimeLabel(r.time) + ' · ' + readyAmount(r.item)).join('\n');
    body.innerHTML = '<p><button id="vsp-history-back">오늘 목록</button> <label>준비일 <input id="vsp-history-date" type="date" value="' + esc(date) + '" max="' + ymd(new Date()) + '"></label></p>' +
    '<p style="font-size:13px;color:#64748b">이 브라우저에 저장된 마지막 준비·확인 기록입니다. 실제 투여 기록과는 다릅니다. 시간은 선택한 준비일 기준입니다.</p>' +
    (rows.length ? rows.map((r) => '<div style="padding:10px 0;border-bottom:1px solid #d6dfdb"><strong>' + esc(r.patient.name + ' · #' + r.patient.code) + '</strong><br>' +
    esc(r.item.drug + ' · ' + plainTimeLabel(r.time) + ' · ' + readyAmount(r.item)) + '</div>').join('') : '<p>이 날짜에 저장된 준비 기록이 없습니다.</p>');
    body.querySelector('#vsp-history-back').onclick = () => show('inj');
    body.querySelector('#vsp-history-date').onchange = (event) => { if (event.target.value) paintPreparationHistory(event.target.value); };
    };
    const paint = (id, sections) => {
    const body = box.querySelector('#vsp-body');
    if (!body) return;
    body.classList.remove('vsp-flk-body');
    const date = ymd(new Date(sections.snapshot?.checkedAt || Date.now()));
    const ready = id === 'inj' ? loadReady(date) : {};
    const changeReady = id === 'inj' ? loadChangeReady(date) : {};
    const view = id === 'inj' ? injectionDisplay(sections, selectedInjectionTimes, ready, changeReady) : null;
    const changedPatientIds = new Set();
    if (view) {
    sections.forEach((section) => section.groups.filter((group) => group.updated)
    .forEach((group) => changedPatientIds.add(group.pid)));
    const allTimes = selectedInjectionTimes.length ? injectionDisplay(sections, [], ready) : view;
    allTimes.display.forEach((section) => section.groups.filter((group) => group.readyChanged)
    .forEach((group) => changedPatientIds.add(group.pid)));
    }
    if (view) {
    const memos = loadMemos();
    view.display.forEach((section) => section.groups.forEach((group) => {
    const memo = memoFor(memos, group);
    group.memo = memo?.text || '';
    const memoDay = memo?.at && !Number.isNaN(new Date(memo.at).getTime()) ? ymd(new Date(memo.at)) : '';
    group.memoAt = memo?.at ? (memoDay && memoDay !== ymd(new Date()) ? memoDay.slice(5).replace('-', '/') + ' ' : '') + checkedTime(memo.at) : '';
    }));
    }
    const ordered = sortSections(view ? view.display : sections, sortMode);
    const prep = view ? preparationText(view.snapshot) : '';
    text = (prep ? prep + '\n\n' : '') + asText(ordered);
    const sortControl =
    '<div class="vsp-sortbar" style="margin:0 -16px;padding:9px 16px;border-bottom:1px solid #e5e7eb;display:flex;align-items:center;gap:10px">' +
    '<strong style="font-size:13px;color:#4b5563">정렬</strong>' +
    '<div class="vsp-sort-options" style="display:flex;border:1px solid #9ca3af;border-radius:6px;overflow:hidden">' +
    ['name', 'cage'].map((mode) => '<button data-sort="' + mode + '" aria-pressed="' + (sortMode === mode) + '" style="font:inherit;font-size:13px;font-weight:700;' +
    'padding:5px 11px;border:0;border-left:' + (mode === 'cage' ? '1px solid #9ca3af' : '0') + ';' +
    'background:' + (sortMode === mode ? '#374151' : '#fff') + ';color:' + (sortMode === mode ? '#fff' : '#374151') + '">' +
    (mode === 'name' ? '이름순' : '장순') + '</button>').join('') + '</div></div>';
    const refresh = id === 'inj' ?
    '<div class="vsp-refresh-row" style="margin:8px 0;display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
    '<button id="vsp-refresh" style="font:inherit;padding:6px 10px;border:1px solid #9ca3af;border-radius:6px;background:#fff">새로 확인</button>' +
    '<button id="vsp-history">이전 준비 기록</button>' +
    '<button id="vsp-undo-review" aria-label="변경 확인 되돌리기" title="변경 확인 되돌리기"' + (loadReviewHistory(date).length ? '' : ' disabled') + '>&#8630;</button>' +
    '<button id="vsp-redo-review" aria-label="변경 확인 다시 실행" title="변경 확인 다시 실행"' + (loadReviewState(date).redo.length ? '' : ' disabled') + '>&#8631;</button>' +
    '<button id="vsp-concentration-toggle" aria-expanded="' + concentrationOpen + '">역가 설정</button>' +
    '<span style="font-size:13px;color:#64748b;font-weight:600">' + esc(sections[0].reviewNote || '현재 확인 시간 미기록') + '</span></div>' : '';
    const availableTimes = new Map();
    if (view) {
    [sections.snapshot, sections.previousSnapshot].forEach((snapshot) => preparationEntries(snapshot)
    .forEach(({ time }) => availableTimes.set(timeKey(time), time)));
    Object.values(ready).filter((record) => record.time).forEach(({ time }) => availableTimes.set(timeKey(time), time));
    }
    selectedInjectionTimes = selectedInjectionTimes.filter((key) => availableTimes.has(key));
    const chip = (key, label, on) => '<button type="button" class="vsp-time-chip" data-time-chip="' + esc(key) + '" aria-pressed="' + on + '">' + esc(label) + '</button>';
    const timeControl = view ? '<div class="vsp-time-filter" id="vsp-time" role="group" aria-label="주사 시간 선택"><span>시간</span>' +
    chip('', '전체', !selectedInjectionTimes.length) + [...availableTimes].sort((a, b) => a[1].order - b[1].order)
    .map(([key, time]) => chip(key, (time.tag === '내일' ? '내일 ' : '') + time.hour + '시', selectedInjectionTimes.includes(key))).join('') + '</div>' : '';
    const selectedNote = view && selectedInjectionTimes.length ?
    '<div class="vsp-time-note" role="status" style="margin:6px 0;padding:6px 10px;border-radius:4px;background:#eff6ff;color:#1e3a8a;font-size:13px;font-weight:700">' +
    esc(keyTimesText(selectedInjectionTimes) + ' 주사만 보는 중 · 체크하면 이 시간 것만 뽑은 것으로 기록') + '</div>' : '';
    const firstCheck = id === 'inj' && (sections.firstCheck || sections.memosCleared) ?
    '<div class="vsp-first-check" style="margin:0 -16px;padding:8px 16px;background:#ecfdf5;border-bottom:1px solid #a7f3d0;color:#065f46;font-weight:700">' +
    [sections.firstCheck ? '오늘 첫 확인 · 기준 목록 저장됨' : '', sections.memosCleared ? '전날 인계 메모 ' + sections.memosCleared + '개 비움' : '']
    .filter(Boolean).join(' · ') + '</div>' : '';
    const changes = id === 'inj' && changedPatientIds.size ?
    '<div class="vsp-changebar" style="margin:0 -16px;padding:10px 16px;background:#f8fafc;border-bottom:1px solid #cbd5e1;display:flex;align-items:center;gap:10px;flex-wrap:wrap">' +
    '<strong style="color:#92400e">[변경] ' + changedPatientIds.size + '명</strong><span style="flex:1"></span>' +
    '<button id="vsp-accept" style="font:inherit;font-weight:700;padding:7px 12px;border:1px solid #0f766e;border-radius:6px;background:#fff;color:#0f766e">전체 변경 확인</button></div>' : '';
    const stockDrugs = typeof doseEngine !== 'undefined' ? doseEngine.list().filter((drug) => drug.unit !== 'IU') : [];
    const stock = typeof doseEngine !== 'undefined' ? doseEngine.getConcentration(concentrationDrug) : null;
    const stockSettings = id === 'inj' && concentrationOpen && stock ?
    '<section class="vsp-stock-settings" aria-label="저장된 역가 설정"><label>약물<select id="vsp-stock-drug">' + stockDrugs.map((drug) =>
    '<option value="' + esc(drug.name) + '"' + (drug.name === concentrationDrug ? ' selected' : '') + '>' + esc(drug.name) + '</option>').join('') +
    '</select></label><label>역가<input id="vsp-stock-value" type="number" min="0" step="any" value="' + stock.value + '"></label>' +
    '<label>단위<select id="vsp-stock-unit"><option value="mg"' + (stock.unit === 'mg' ? ' selected' : '') + '>mg/mL</option>' +
    '<option value="ug"' + (stock.unit === 'ug' ? ' selected' : '') + '>µg/mL</option></select></label>' +
    '<button id="vsp-stock-save">저장</button><button id="vsp-stock-reset">기본값 복원</button>' +
    '<span class="vsp-stock-state">' + (savedConcentrations[concentrationDrug] ? '변경 역가 · 이 브라우저에 저장됨' : '기본 역가') + '</span>' +
    '<div id="vsp-stock-error" role="alert"></div></section>' : '';
    body.innerHTML = '<div class="vsp-list-controls">' + sortControl + timeControl + '</div>' + refresh + stockSettings + firstCheck + changes + (view ? ampuleHtml(view.snapshot) : '') + render(ordered, id);
    if (selectedNote) body.querySelector('.vsp-list-controls').insertAdjacentHTML('afterend', selectedNote);
    const stockToggle = body.querySelector('#vsp-concentration-toggle');
    if (stockToggle) stockToggle.onclick = () => { concentrationOpen = !concentrationOpen; paint(id, sections); };
    const stockPicker = body.querySelector('#vsp-stock-drug');
    if (stockPicker) {
    stockPicker.onchange = () => { concentrationDrug = stockPicker.value; paint(id, sections); };
    const unitPicker = body.querySelector('#vsp-stock-unit');
    let oldUnit = unitPicker.value;
    unitPicker.onchange = () => {
    const input = body.querySelector('#vsp-stock-value');
    if (Number(input.value) > 0 && unitPicker.value !== oldUnit) input.value = Number(input.value) * (oldUnit === 'mg' ? 1000 : 0.001);
    oldUnit = unitPicker.value;
    };
    const applyStock = (reset) => {
    const value = Number(body.querySelector('#vsp-stock-value').value);
    const unit = unitPicker.value;
    const error = body.querySelector('#vsp-stock-error');
    if (!reset && (!Number.isFinite(value) || !(value > 0))) { error.textContent = '역가는 0보다 큰 숫자로 입력하세요.'; return; }
    const next = { ...savedConcentrations };
    if (reset) delete next[concentrationDrug];
    else next[concentrationDrug] = { value, unit };
    if (!storageSet(concentrationKey, JSON.stringify(next))) { error.textContent = '역가를 저장할 수 없습니다. 브라우저 저장 공간을 확인하세요.'; return; }
    savedConcentrations = next;
    doseEngine.setConcentration(concentrationDrug, reset ? null : value, unit);
    Object.keys(sections.snapshot?.patients || {}).forEach((pid) => refreshLocalInjectionPatient(sections, pid));
    paint(id, sections);
    };
    body.querySelector('#vsp-stock-save').onclick = () => applyStock(false);
    body.querySelector('#vsp-stock-reset').onclick = () => applyStock(true);
    }
    body.querySelectorAll('[data-time-chip]').forEach((button) => {
    button.onclick = () => {
    const key = button.dataset.timeChip;
    if (!key) selectedInjectionTimes = [];
    else if (selectedInjectionTimes.includes(key)) selectedInjectionTimes = selectedInjectionTimes.filter((value) => value !== key);
    else selectedInjectionTimes = [...selectedInjectionTimes, key];
    paint(id, sections);
    };
    });
    body.querySelectorAll('[data-patient-memo]').forEach((area) => {
    const grow = () => { area.style.height = 'auto'; area.style.height = Math.max(32, area.scrollHeight + 2) + 'px'; };
    grow();
    area.addEventListener('input', () => {
    grow();
    const memoPid = decodeURIComponent(area.dataset.patientMemo);
    const owner = ordered.flatMap((section) => section.groups).find((group) => group.pid === memoPid);
    const saved = saveMemo(memoPid, area.value, owner?.sortName || '');
    const stamp = area.parentNode.querySelector('.vsp-memo-time');
    if (saved === false) { if (stamp) stamp.textContent = '저장 실패 · 브라우저 저장 공간 확인'; return; }
    if (saved && stamp) stamp.textContent = checkedTime(saved.at) + ' 저장';
    else if (saved) area.insertAdjacentHTML('afterend', '<span class="vsp-memo-time" style="display:block;font-size:11px;color:#64748b">' + checkedTime(saved.at) + ' 저장</span>');
    else if (stamp) stamp.remove();
    });
    area.addEventListener('change', () => {
    const pid = decodeURIComponent(area.dataset.patientMemo);
    ordered.forEach((section) => section.groups.forEach((group) => { if (group.pid === pid) group.memo = area.value; }));
    text = (prep ? prep + '\n\n' : '') + asText(ordered);
    });
    });
    const persistReady = (records, changes, pid) => {
    const archive = loadPreparationArchive(date);
    Object.keys(archive).filter((key) => archive[key].pid === pid).forEach((key) => delete archive[key]);
    Object.entries(records).filter(([, record]) => record.pid === pid).forEach(([key, record]) => { archive[key] = record; });
    const saved = writeReviewStorage([[readyKey(date), JSON.stringify(records)],
    [changeReadyKey(), JSON.stringify({ date, checks: changes })],
    [preparationArchiveKey(date), JSON.stringify(archive)]]);
    if (!saved) storageAlert('준비 기록을 저장하지 못했습니다. 브라우저 저장 공간을 확인해주세요.');
    paint(id, sections);
    };
    body.querySelectorAll('[data-patient-ready]').forEach((checkbox) => {
    checkbox.onchange = () => {
    const pid = decodeURIComponent(checkbox.dataset.patientReady);
    const selected = selectedInjectionTimes.slice();
    const records = loadReady(date);
    const fresh = injectionDisplay(sections, [], records);
    const next = togglePatientReady(records, pid, selected, checkbox.checked, fresh.entries.values(), sections.snapshot.patients[pid]);
    if (!next) { paint(id, sections); return; }
    const changeTime = (key) => { try { return JSON.parse(key)[2]; } catch (_) { return ''; } };
    const changes = Object.fromEntries(Object.entries(loadChangeReady(date)).filter(([key, record]) =>
    record.pid !== pid || (selected.length && !selected.includes(changeTime(key)))));
    persistReady(next, changes, pid);
    };
    });
    body.querySelectorAll('[data-change-prepared]').forEach((checkbox) => {
    checkbox.onchange = () => {
    const ids = JSON.parse(decodeURIComponent(checkbox.dataset.changePrepared));
    const records = loadReady(date);
    const checks = loadChangeReady(date);
    const fresh = injectionDisplay(sections, '', records, checks);
    const next = setChangeReady(fresh, checks, ids, checkbox.checked);
    const archive = loadPreparationArchive(date);
    fresh.observations.forEach((observation, key) => {
    if (JSON.stringify(checks[key]) === JSON.stringify(next[key])) return;
    if (!checkbox.checked) {
    if (records[key]) archive[key] = records[key];
    else delete archive[key];
    } else {
    archive[key] = { pid: observation.pid, patient: sections.snapshot.patients[observation.pid] || records[key]?.patient,
    item: observation.item, time: observation.time, inactive: observation.inactive,
    signature: observation.signature, preparedAt: new Date().toISOString() };
    }
    });
    if (!writeReviewStorage([[changeReadyKey(), JSON.stringify({ date, checks: next })],
    [preparationArchiveKey(date), JSON.stringify(archive)]])) {
    storageAlert('변경분 준비 기록을 저장하지 못했습니다. 브라우저 저장 공간을 확인해주세요.');
    }
    paint(id, sections);
    };
    });
    body.querySelectorAll('[data-ready-confirm]').forEach((button) => {
    button.onclick = () => {
    const keys = JSON.parse(decodeURIComponent(button.dataset.readyConfirm));
    const records = loadReady(date);
    const fresh = injectionDisplay(sections, selectedInjectionTimes, records);
    if (!saveInjectionReview(date, null, acknowledgePrepared(fresh, records, keys), 'individual')) {
    storageAlert('변경 확인을 저장하지 못했습니다. 브라우저 저장 공간을 확인해주세요.');
    return;
    }
    paint(id, sections);
    };
    });
    body.querySelectorAll('[data-sort]').forEach((button) => {
    button.onclick = () => { sortMode = button.dataset.sort; paint(id, sections); };
    });
    const accept = body.querySelector('#vsp-accept');
    if (accept) accept.onclick = () => {
    const records = loadReady(date);
    const fresh = injectionDisplay(sections, '', records);
    const next = acknowledgePrepared(fresh, records);
    const baseline = alignedBaseline(sections.snapshot, sections.previousSnapshot);
    if (!saveInjectionReview(date, baseline, next)) {
    storageAlert('변경 확인을 저장하지 못했습니다. 브라우저 저장 공간을 확인해주세요.');
    return;
    }
    sections.previousSnapshot = baseline;
    sections.firstCheck = false;
    refreshInjectionComparison(sections);
    paint(id, sections);
    };
    const refreshButton = body.querySelector('#vsp-refresh');
    if (refreshButton) refreshButton.onclick = () => show('inj', true);
    ['undo', 'redo'].forEach((direction) => {
    const button = body.querySelector('#vsp-' + direction + '-review');
    if (button) button.onclick = () => {
    if (!(direction === 'undo' ? undoInjectionReview(date) : redoInjectionReview(date))) {
    alert('변경 확인 기록을 복원하지 못했습니다. 기준 목록이나 브라우저 저장 공간을 확인해주세요.');
    return;
    }
    const previous = loadBaseline(date);
    sections.previousSnapshot = previous || JSON.parse(JSON.stringify(sections.snapshot));
    sections.firstCheck = !previous;
    refreshInjectionComparison(sections);
    paint(id, sections);
    };
    });
    body.querySelectorAll('[data-patient-weight]').forEach((input) => {
    const applyWeight = () => {
    const value = Number(input.value);
    if (value > 0) manualPatientWeights.set(String(input.dataset.pid), String(value));
    else manualPatientWeights.delete(String(input.dataset.pid));
    if (refreshLocalInjectionPatient(sections, String(input.dataset.pid))) paint('inj', sections);
    };
    input.addEventListener('change', applyWeight);
    input.addEventListener('blur', applyWeight);
    input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); input.blur(); }
    });
    });
    body.querySelectorAll('[data-manual-box]').forEach((manualBox) => {
    const update = () => {
    const value = (name) => manualBox.querySelector('[data-manual="' + name + '"]')?.value || '';
    const values = {
    dose: value('dose'), doseUnit: value('doseUnit'),
    concentration: value('concentration'), concentrationUnit: value('concentrationUnit'),
    };
    manualEntries.set(manualKey(manualBox.dataset.pid, manualBox.dataset.drug), values);
    const result = doseEngine.calculate(manualBox.dataset.drug, manualBox.dataset.written,
    values.weight ? values.weight + ' kg' : manualBox.dataset.weightValue,
    manualBox.dataset.instruction, {
    written: values.dose && values.doseUnit ? values.dose + values.doseUnit : '',
    concentration: values.concentration, concentrationUnit: values.concentrationUnit,
    });
    const output = manualBox.querySelector('[data-manual-result]');
    const volume = output.querySelector('[data-manual-volume]');
    const basis = output.querySelector('[data-manual-basis]');
    const nsRatio = Number(manualBox.dataset.dilutionRatio || 0);
    const nsText = result.volume != null && nsRatio > 0 ? ' + NS ' + volumeText(result.volume * nsRatio) + ' mL' : '';
    volume.textContent = result.volume == null ? result.text : result.text + nsText;
    volume.style.color = result.volume == null ? '#b45309' : '#0f766e';
    basis.textContent = result.volume == null ? '' : result.basis + (nsText ? ' · 희석 NS 포함' : '');
    if (refreshLocalInjectionPatient(sections, String(manualBox.dataset.pid))) {
    const refreshedView = injectionDisplay(sections, selectedInjectionTimes, loadReady(date));
    const prep = preparationText(refreshedView.snapshot);
    text = (prep ? prep + '\n\n' : '') + asText(sortSections(refreshedView.display, sortMode));
    const summary = body.querySelector('#vsp-prep-summary');
    if (summary) summary.outerHTML = ampuleHtml(refreshedView.snapshot);
    }
    };
    manualBox.querySelectorAll('input,select').forEach((control) => {
    control.addEventListener('input', update);
    control.addEventListener('change', () => { update(); paint(id, sections); });
    });
    update();
    });
    };
    const show = async (id, force = false) => {
    const currentRequest = ++requestId;
    const body = box.querySelector('#vsp-body');
    if (!body) return;
    body.innerHTML = '<p>불러오는 중…</p>';
    box.querySelectorAll('[data-tab]').forEach((b) => {
    const on = b.dataset.tab === id;
    b.setAttribute('aria-current', on ? 'page' : 'false');
    });
    try {
    const sections = await TABS.find((t) => t.id === id).run(ymd(new Date()), force);
    if (currentRequest !== requestId || !box.isConnected) return;
    if (id === 'calc') paintCalculator(sections);
    else if (id === 'flk') paintFlk(sections);
    else paint(id, sections);
    } catch (e) {
    if (currentRequest !== requestId || !box.isConnected) return;
    text = '';
    body.innerHTML = '<p style="color:#b91c1c">' + esc(e.message) + '</p>';
    }
    };
    box.querySelector('#vsp-x').onclick = () => { requestId += 1; box.remove(); };
    box.addEventListener('click', (event) => {
    if (event.target.id === 'vsp-history') paintPreparationHistory(shift(ymd(new Date()), -1));
    });
    box.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => show(b.dataset.tab, b.dataset.tab === 'inj')));
    box.querySelector('#vsp-copy').onclick = async (e) => {
    try { await navigator.clipboard.writeText(text); e.target.textContent = '복사됨'; }
    catch (_) { e.target.textContent = '복사 실패'; }
    };
    show('blood');
    }
    function mountButton() {
    if (document.getElementById('vsp-btn')) return;
    const btn = document.createElement('button');
    btn.id = 'vsp-btn';
    btn.textContent = '목록';
    btn.setAttribute('style', 'position:fixed;right:18px;bottom:18px;z-index:2147483646;' +
    'width:64px;height:64px;border:0;border-radius:32px;background:#0f766e;color:#fff;' +
    'font:700 16px/1 -apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo",sans-serif;' +
    'box-shadow:0 4px 14px rgba(0,0,0,.25);cursor:pointer');
    btn.onclick = open;
    document.body.appendChild(btn);
    }
    if (!location.hostname.endsWith('vetsync4.vetu1.com')) {
    alert('VetSync 화면에서 눌러주세요.');
    } else if (window.__VETSYNC_BUTTON) {
    mountButton();
    setInterval(mountButton, 3000);
    } else {
    open();
    }
    })();
  };
  const ready = () => document.body && !location.pathname.startsWith('/login') && localStorage.getItem('auth-storage');
  const timer = setInterval(() => {
    const autoOpen = sessionStorage.getItem(TRIGGER) === '1';
    if (!autoOpen) {
      if (!ready()) return;
      clearInterval(timer);
      launchPanel(true);
      return;
    }
    const startedAt = Number(sessionStorage.getItem(STARTED_AT)) || Date.now();
    if (Date.now() - startedAt > WAIT_LIMIT_MS) {
      clearInterval(timer);
      sessionStorage.removeItem(TRIGGER);
      sessionStorage.removeItem(STARTED_AT);
      return;
    }
    if (!ready()) return;

    sessionStorage.removeItem(TRIGGER);
    sessionStorage.removeItem(STARTED_AT);
    clearInterval(timer);
    launchPanel(false);

    const watchAuth = setInterval(() => {
      const panel = document.getElementById('vsp');
      if (!panel) {
        clearInterval(watchAuth);
        return;
      }
      const message = panel.textContent || '';
      const expired = /접속이 만료됐습니다|로그인이 안 되어 있습니다|서버 응답 401|병원 접근 오류(403)/.test(message);
      if (expired) {
        clearInterval(watchAuth);
        if (sessionStorage.getItem(AUTH_RETRY) !== '1') {
          sessionStorage.setItem(AUTH_RETRY, '1');
          sessionStorage.setItem(TRIGGER, '1');
          sessionStorage.setItem(STARTED_AT, String(Date.now()));
          location.reload();
        } else {
          sessionStorage.removeItem(AUTH_RETRY);
        }
        return;
      }
      if (message && !message.includes('불러오는 중')) {
        sessionStorage.removeItem(AUTH_RETRY);
        clearInterval(watchAuth);
      }
    }, 300);
  }, 300);
})();
