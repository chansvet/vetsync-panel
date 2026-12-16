const assert = require('assert');
const fs = require('fs');
const vm = require('vm');

let source = fs.readFileSync('vetsync-panel.src.js', 'utf8');
source = source.replace(
  "  if (!location.hostname.endsWith('vetsync4.vetu1.com')) {\n    alert('VetSync 화면에서 눌러주세요.');\n  } else if (window.__VETSYNC_BUTTON) {\n    mountButton();\n    // 화면이 다시 그려지면서 버튼이 사라질 수 있으므로 주기적으로 확인한다\n    setInterval(mountButton, 3000);\n  } else {\n    open();\n  }",
  '  globalThis.__test = { compareSnapshot, render, asText, rawItem, toHtml, patientTitleHtml, sortSections, latestWeight, yesterdayWeights, unextendedBloodRows, cache, pickInj, checkedTime, breedOf, flkValues, calculateFlk, ampuleNeeds, preparationSignature, preparationEntries, filterInjectionSnapshot, injectionDisplay, togglePatientReady, acknowledgePrepared, saveInjectionReview, undoInjectionReview, redoInjectionReview, loadReviewHistory, loadReviewState, setChangeReady, prunePanelStorage, writeReviewStorage, storageUsage, resetMemosForDay, saveMemo, memoFor, alignedBaseline };'
);
const context = {};
vm.createContext(context);
vm.runInContext(source, context);

const item = (drug, dose, route, times, extra = {}) => ({
  match: drug.toLowerCase(), drug, dose, route, frequency: '', note: '', instruction: '', conditional: false,
  times: times.map(([tag, hour, order, cancelled]) => ({ tag, hour, order, cancelled: !!cancelled })), ...extra,
});
const patient = (name, predicted, items) => ({
  pid: name, name, code: '12345', breed: '푸들', weight: '5.2 kg', cage: 'A1', predicted, items,
});

const old = {
  patients: {
    p1: patient('쪼코', true, [
      item('SAM', '22mpk', 'IV', [['오늘', 17, 17], ['내일', 1, 101]]),
      item('maro', '1mpk', 'SC', [['오늘', 21, 21]]),
    ]),
    p2: patient('퇴원환자', false, [item('cefa', '20mpk', 'IV', [['오늘', 17, 17]])]),
  },
};
const current = {
  patients: {
    p1: patient('쪼코', false, [
      item('SAM', '20mpk', 'IV', [['오늘', 17, 17], ['내일', 9, 109]]),
      item('maro', '1mpk', 'SC', [['오늘', 21, 21]]),
      item('B12', '', 'IM', [['오늘', 18, 18]]),
    ]),
  },
};
const states = { p1: { extended: true, discharged: false }, p2: { extended: false, discharged: true } };
const compared = context.__test.compareSnapshot(current, old, states);
const sections = [{ heading: '주사', groups: compared.normal }];
const html = context.__test.render(sections);
const text = context.__test.asText(sections);

assert.strictEqual(compared.changes, 2);
assert.deepStrictEqual({ ...compared.changeKinds }, { changed: 2 });
// 연장 환자는 바뀐 주사제만 [변경] 칸에 적고, 주사제 제거만 있는 퇴원 환자는 퇴원 표시만 남는다.
assert.deepStrictEqual([...html.matchAll(/class="vsp-updated-tag"[^>]*>\[([^\]]*)\]/g)].map((m) => m[1]), ['주사제 추가 · SAM']);
assert.ok(text.includes('[연장] [주사제 추가 · SAM]'));
// 연장만 되고 주사제가 그대로면 [변경] 칸 없이 연장만 보인다(예측한 내일 시간과 달라도 같다).
const extOld = { patients: { e: patient('연장만', true, [item('SAM', '22mpk', 'IV', [['오늘', 17, 17], ['내일', 1, 101]])]) } };
const extNow = { patients: { e: patient('연장만', false, [item('SAM', '22mpk', 'IV', [['오늘', 17, 17], ['내일', 9, 109]])]) } };
const extHtml = context.__test.render([{ heading: '주사', groups: context.__test.compareSnapshot(extNow, extOld, { e: { extended: true } }).normal }]);
assert.match(extHtml, />연장<\/span>/);
assert.doesNotMatch(extHtml, /vsp-updated-tag/);
assert.match(html, /쪼코 .*5\.2 kg.*#12345 · 푸들/);
assert.match(html, /background:#fef08a[^>]+>연장<\/span>/);
assert.match(html, /SAM <span[^>]+>20mpk<\/span> IV/);
assert.doesNotMatch(html, />22mpk<\/span>→/);
assert.match(html, /<span[^>]+>내일 9시<\/span>/);
assert.match(html, /line-through[^>]+><u style="font-weight:800">내일 1시<\/u><\/span>/);
assert.match(html, /maro 1mpk <u style="font-weight:800">SC<\/u> \(21시\)/);
assert.match(html, /color:#b45309[^>]+>B12 <u style="font-weight:800">IM<\/u> \(18시\)<\/span>/);
assert.match(html, /퇴원환자 .*5\.2 kg.*#12345 · 푸들/);
assert.match(html, /text-decoration:line-through[^>]+>퇴원<\/span>/);
assert.match(html, /line-through[^>]+>cefa 20mpk IV \(17시\)<\/span>/);
assert.doesNotMatch(html, />삭제<\/span>|>추가<\/span>/);
assert.match(html, /border-left:3px solid #64748b/);
assert.ok(!html.includes('>SAM</span>'));
assert.ok(text.includes('쪼코 (5.2 kg · #12345 · 푸들) A1 [연장]'));
assert.ok(text.includes('maro 1mpk **__SC__** (21시)'));
assert.ok(!text.includes('[추가]'));
assert.ok(!text.includes('[삭제]'));
assert.ok(text.includes('~~cefa 20mpk IV (17시)~~'));

const oldWeight = patient('체중변경', false, [item('SAM', '22mpk', 'IV', [['오늘', 17, 17]])]);
oldWeight.weight = '4.8 kg';
const newWeight = patient('체중변경', false, [item('SAM', '22mpk', 'IV', [['오늘', 17, 17]])]);
newWeight.weight = '5.15 kg';
const weightChange = context.__test.compareSnapshot(
  { patients: { weight: newWeight } }, { patients: { weight: oldWeight } }, {}
);
assert.strictEqual(weightChange.changes, 1);
assert.strictEqual(weightChange.changeKinds.changed, 1);
assert.strictEqual(weightChange.normal[0].previousWeight, '4.8 kg');
const weightChangeSections = [{ heading: '주사', groups: weightChange.normal }];
assert.match(context.__test.render(weightChangeSections), /color:#b45309[^>]+>5\.15 kg<\/span>/);
assert.doesNotMatch(context.__test.render(weightChangeSections), /4\.8 kg/);
assert.ok(!context.__test.asText(weightChangeSections).includes('4.8 kg'));

const unchanged = context.__test.compareSnapshot(current, JSON.parse(JSON.stringify(current)), states);
assert.strictEqual(unchanged.changes, 0);
assert.ok(!context.__test.render([{ heading: '주사', groups: unchanged.normal }]).includes('[변경]'));
assert.ok(!context.__test.render([{ heading: '주사', groups: unchanged.normal }]).includes('color:#c2410c'));

const bloodTitleHtml = context.__test.patientTitleHtml('솜이(오*호) (#12345 · 말티즈)');
assert.match(bloodTitleHtml, /솜이\(오\*호\).*#12345 · 말티즈/);
assert.doesNotMatch(bloodTitleHtml, /font-size:15px[^>]+>#12345/);
const manualWeightHtml = context.__test.patientTitleHtml('체중없음 (- kg · #999 · 믹스)', '', true, '5.2', 'p-weight');
assert.match(manualWeightHtml, /placeholder="체중"/);
assert.match(manualWeightHtml, /text-align:center/);
assert.match(manualWeightHtml, /<span[^>]*>kg<\/span>/);
assert.strictEqual(context.__test.breedOf({ breed: null }), '품종 미상');
assert.strictEqual(context.__test.breedOf({ breed: { name: '푸들' } }), '푸들');

const today = (hour) => [['오늘', hour, hour]];
const routeHtml = context.__test.toHtml(context.__test.rawItem(item('maro', '1mpk', 'SC', today(21))));
assert.match(routeHtml, /^maro 1mpk <u style="font-weight:800">SC<\/u> \(21시\)$/);
assert.ok(!routeHtml.startsWith('<u style="font-weight:800">'));

const bidNormal = context.__test.toHtml(context.__test.rawItem(item('cefa', '20mpk', 'IV', today(21), { frequency: 'BID' })));
const bidChanged = context.__test.toHtml(context.__test.rawItem(item('cefa', '20mpk', 'IV', today(17), { frequency: 'BID' })));
const tidChanged = context.__test.toHtml(context.__test.rawItem(item('SAM', '20mpk', 'IV', today(21), { frequency: 'TID' })));
const sidVariable = context.__test.toHtml(context.__test.rawItem(item('maro', '1mpk', 'SC', today(18), { frequency: 'SID' })));
const inferredBid = context.__test.toHtml(context.__test.rawItem(item('cefa', '20mpk', 'IV', [
  ['오늘', 17, 17], ['내일', 9, 109],
])));
const inferredTid = context.__test.toHtml(context.__test.rawItem(item('SAM', '20mpk', 'IV', [
  ['오늘', 21, 21], ['내일', 1, 101], ['내일', 9, 109],
])));
assert.ok(bidNormal.includes('(21시)'));
assert.ok(!bidNormal.includes('<u style="font-weight:800">'));
assert.ok(bidChanged.includes('(<u style="font-weight:800">17시</u>)'));
assert.ok(tidChanged.includes('(<u style="font-weight:800">21시</u>)'));
assert.ok(sidVariable.includes('(18시)'));
assert.ok(!sidVariable.includes('(<u style="font-weight:800">18시</u>)'));
assert.ok(inferredBid.includes('(<u style="font-weight:800">17시</u>, 내일 9시)'));
assert.ok(inferredTid.includes('(<u style="font-weight:800">21시</u>, 내일 1시, 내일 9시)'));

const cancelledLast = context.__test.toHtml(context.__test.rawItem(item('SAM', '22mpk', 'IV', [
  ['오늘', 17, 17], ['내일', 1, 101], ['내일', 9, 109, true],
], { frequency: 'TID' })));
assert.match(cancelledLast, /border:1px solid #9ca3af[^>]+>제외: 내일 9시<\/span>/);
assert.doesNotMatch(cancelledLast, /line-through|마지막 시간 취소/);

const cancelledMiddle = context.__test.toHtml(context.__test.rawItem(item('SAM', '22mpk', 'IV', [
  ['오늘', 17, 17], ['오늘', 21, 21, true], ['내일', 1, 101], ['내일', 9, 109],
], { frequency: 'QID' })));
assert.match(cancelledMiddle, /17시.*제외: 21시.*내일 1시.*내일 9시/);

const cancelledOnly = context.__test.toHtml(context.__test.rawItem(item('SAM', '22mpk', 'IV', [
  ['오늘', 21, 21, true],
], { frequency: 'SID' })));
assert.match(cancelledOnly, /line-through[^>]+>SAM 22mpk IV/);
assert.ok((cancelledOnly.match(/line-through/g) || []).length >= 2);
assert.match(html, /border-bottom:2px solid #94a3b8/);
const bloodHtml = context.__test.render([{ heading: '채혈', groups: compared.normal }], 'blood');
assert.doesNotMatch(bloodHtml, /border-bottom:2px solid #94a3b8/);
assert.match(bloodHtml, /border-bottom:1px solid #e5e7eb/);

const multipleAdds = context.__test.compareSnapshot(
  { patients: { one: patient('추가환자', false, [
    item('B12', '', 'IM', today(18)), item('DPO', '', 'SC', today(19)),
  ]) } },
  { patients: { one: patient('추가환자', false, []) } },
  {}
);
assert.strictEqual(multipleAdds.changes, 1);
assert.strictEqual(multipleAdds.changeKinds.changed, 1);

const activeSam = patient('취소변경', false, [item('SAM', '22mpk', 'IV', [
  ['오늘', 17, 17], ['내일', 1, 101], ['내일', 9, 109],
], { frequency: 'TID' })]);
const cancelledSam = patient('취소변경', false, [item('SAM', '22mpk', 'IV', [
  ['오늘', 17, 17], ['내일', 1, 101], ['내일', 9, 109, true],
], { frequency: 'TID' })]);
const cancelledChange = context.__test.compareSnapshot(
  { patients: { cancelled: cancelledSam } }, { patients: { cancelled: activeSam } }, {}
);
assert.strictEqual(cancelledChange.changes, 1);
assert.strictEqual(cancelledChange.normal[0].updated, true);
const cancelledChangeHtml = context.__test.render([{ heading: '주사', groups: cancelledChange.normal }]);
assert.match(cancelledChangeHtml, /제외: 내일 9시/);
assert.doesNotMatch(cancelledChangeHtml, /내일 9시<\/u> 취소|마지막 시간 취소/);
assert.match(cancelledChangeHtml, /vsp-updated-tag[^>]*>\[SAM\]</);
assert.doesNotMatch(cancelledChangeHtml, /vsp-change-summary/);
assert.strictEqual((cancelledChangeHtml.match(/내일 9시/g) || []).length, 1);

const reviewText = context.__test.asText([{ heading: '주사', reviewNote: '이전 확인 15:03 → 현재 확인 16:12', groups: [] }]);
assert.ok(reviewText.includes('이전 확인 15:03 → 현재 확인 16:12'));
assert.strictEqual(context.__test.checkedTime('2026-09-12T06:03:00.000Z'), '15:03');

const bloodChart = {
  discharged: false, cageLabel: 'A장-3',
  patient: { patientId: 'not-extended', name: '미연장환자', hospitalPatientCode: '444', breed: '믹스', species: 'DOG' },
};
const unextended = context.__test.unextendedBloodRows([bloodChart], [{}], [], '2026-09-12');
assert.strictEqual(unextended.length, 1);
assert.deepStrictEqual(Array.from(unextended[0].body), ['연장되지 않음']);
assert.strictEqual(context.__test.unextendedBloodRows([bloodChart], [{}], [{ ...bloodChart, discharged: false }], '2026-09-12').length, 0);

const weightDetail = { sections: [{ rows: [{
  measurementRole: 'WEIGHT', displayName: '체중', cells: [
    { hourSlot: 8, resultSlots: [{ value: '4.8' }] },
    { hourSlot: 10, resultSlots: [{ value: '5.15 kg' }] },
  ],
}] }] };
const weightChart = { patient: {} };
assert.strictEqual(context.__test.latestWeight(weightDetail, weightChart), '5.15 kg');
assert.strictEqual(context.__test.latestWeight({ sections: [] }, weightChart), '- kg');
context.__test.cache['2026-09-11'] = {
  charts: [{ patient: { patientId: 'previous-weight', weight: 4.8 } }],
  details: [weightDetail],
};

const skippedChart = {
  discharged: false, cageLabel: 'A장-1',
  patient: { patientId: 'p3', name: '취소환자', hospitalPatientCode: '333', breed: '믹스', weight: 6.2 },
};
const skippedDetail = { sections: [{ section: 'TREATMENT', rows: [{
  displayName: 'SAM 22mpk IV TID', instructionText: '', cells: [
    { hourSlot: 17, status: 'PLANNED' }, { hourSlot: 21, status: 'SKIPPED' },
  ],
}] }] };
const actualRows = context.__test.pickInj(skippedChart, skippedDetail, '2026-09-12', [17, 21], '오늘');
assert.strictEqual(actualRows.length, 2);
assert.strictEqual(actualRows[1].cancelled, true);
assert.strictEqual(actualRows[0].weight, '6.2 kg');
const predictedRows = context.__test.pickInj(skippedChart, skippedDetail, '2026-09-12', [17, 21], '내일', false);
assert.strictEqual(predictedRows.length, 1);

const currentBid = patient('기존기록', false, [item('cefa', '20mpk', 'IV', today(21), { frequency: 'BID', note: 'BID' })]);
const legacyBid = JSON.parse(JSON.stringify(currentBid));
delete legacyBid.items[0].frequency;
const compatible = context.__test.compareSnapshot(
  { patients: { legacy: currentBid } }, { patients: { legacy: legacyBid } }, {}
);
assert.strictEqual(compatible.changes, 0);

const sortable = [{ heading: '정렬', groups: [
  { title: '다', sortName: '다', sortCage: 'D장-1', body: [] },
  { title: '가', sortName: '가', sortCage: 'A장-10', body: [] },
  { title: '라', sortName: '라', sortCage: 'ICU-2', body: [] },
  { title: '나', sortName: '나', sortCage: 'B장-3', body: [] },
  { title: '마', sortName: '마', sortCage: 'C장-1', body: [] },
  { title: '바', sortName: '바', sortCage: 'A장-2', body: [] },
] }];
assert.deepStrictEqual(
  Array.from(context.__test.sortSections(sortable, 'name')[0].groups, (g) => g.title),
  ['가', '나', '다', '라', '마', '바']
);
assert.deepStrictEqual(
  Array.from(context.__test.sortSections(sortable, 'cage')[0].groups, (g) => g.title),
  ['나', '바', '가', '라', '마', '다']
);

const readySnapshot = { checkedAt: '2026-10-07T06:00:00Z', patients: {
  ready: patient('준비환자', false, [item('SAM', '22mpk', 'IV', [['오늘', 17, 17], ['내일', 1, 101]], {
    calculation: { volume: .5, text: '0.50 mL', basis: '22 mpk · 150 mg/mL' },
  })]),
} };
readySnapshot.patients.ready.pid = 'ready';
const readyEntries = context.__test.preparationEntries(readySnapshot);
const readyEntry = readyEntries[0];
const readyRecords = Object.fromEntries(readyEntries.map((entry) => [entry.id, JSON.parse(JSON.stringify({ ...entry,
  patient: { ...entry.patient, items: [] }, preparedAt: '2026-10-07T06:01:00Z',
}))]));
readyRecords['@patient:ready'] = { pid: 'ready', completed: true, patient: { ...readyEntry.patient, items: [] } };
const readySections = [{ heading: '주사', groups: [] }];
readySections.snapshot = readySnapshot;
readySections.previousSnapshot = JSON.parse(JSON.stringify(readySnapshot));
readySections.states = {};
let readyView = context.__test.injectionDisplay(readySections, '', readyRecords);
let readyHtml = context.__test.render(readyView.display, 'inj');
assert.match(readyHtml, /data-patient-ready="ready" checked/);
assert.doesNotMatch(readyHtml, /data-ready-confirm/);
assert.strictEqual((readyHtml.match(/data-patient-ready=/g) || []).length, 1);
assert.doesNotMatch(readyHtml, /data-ready=/);
assert.match(readyHtml, /vsp-treatment-prepared/);
readySections.snapshot = JSON.parse(JSON.stringify(readySnapshot));
readySections.snapshot.patients.ready.items[0].calculation = { volume: .7, text: '0.70 mL', basis: '22 mpk · 150 mg/mL' };
readyView = context.__test.injectionDisplay(readySections, '오늘|17', readyRecords);
readyHtml = context.__test.render(readyView.display, 'inj');
assert.match(readyHtml, /data-patient-ready="ready" checked/);
assert.doesNotMatch(readyHtml, /vsp-treatment-prepared/);
assert.match(readyHtml, /data-ready-confirm/);
// mpk 변화 없이 mL만 바뀐 약은 [변경] 칸에 적지 않고, 이전 값이나 약별 변경 설명도 보이지 않는다.
assert.doesNotMatch(readyHtml, /vsp-updated-tag/);
assert.doesNotMatch(readyHtml, /vsp-change-what|vsp-change-summary|0\.50 mL|vsp-ready-before|line-through/);
assert.match(readyHtml, /0.70 mL/);
assert.strictEqual((readyHtml.match(/0.70 mL/g) || []).length, 1);
assert.doesNotMatch(readyHtml, /vsp-ready-now/);
assert.strictEqual(readyView.snapshot.patients.ready.items[0].times.length, 1);
assert.strictEqual(readySections.snapshot.patients.ready.items[0].times.length, 2);
assert.strictEqual(readyRecords[readyEntry.id].item.calculation.volume, .5);
// Updating the baseline alone cannot clear preparation changes; bulk review updates both.
readySections.previousSnapshot = JSON.parse(JSON.stringify(readySections.snapshot));
assert.match(context.__test.render(context.__test.injectionDisplay(readySections, '', readyRecords).display, 'inj'), /data-ready-confirm/);
const allReadyView = context.__test.injectionDisplay(readySections, '', readyRecords);
const changesDone = context.__test.setChangeReady(allReadyView, {}, [readyEntry.id], true);
assert.strictEqual(Object.keys(changesDone).length, 2);
const doneView = context.__test.injectionDisplay(readySections, '', readyRecords, changesDone);
const doneHtml = context.__test.render(doneView.display, 'inj');
assert.match(doneHtml, /vsp-ready-prepared/);
assert.match(doneHtml, /data-change-prepared="[^"]+"[^>]+checked/);
assert.match(doneHtml, /data-patient-ready="ready" checked/);
assert.ok(!doneView.display[0].groups[0].preparationChanged[0]);
assert.strictEqual(Object.keys(context.__test.setChangeReady(allReadyView, changesDone, [readyEntry.id], false)).length, 0);
const reviewed = context.__test.acknowledgePrepared(allReadyView, readyRecords);
assert.doesNotMatch(context.__test.render(context.__test.injectionDisplay(readySections, '', reviewed).display, 'inj'), /data-ready-confirm/);
assert.ok(reviewed['@patient:ready'].completed);
assert.ok(Object.values(reviewed).filter((r) => r.item).every((r) => r.item.calculation.volume === .7));
assert.strictEqual(readyRecords[readyEntry.id].item.calculation.volume, .5);
const laterChange = JSON.parse(JSON.stringify(readySections.snapshot));
laterChange.patients.ready.items[0].calculation.volume = .8;
const laterSections = [{ heading: '주사', groups: [] }];
Object.assign(laterSections, {snapshot:laterChange, previousSnapshot:readySections.snapshot, states:{}});
assert.match(context.__test.render(context.__test.injectionDisplay(laterSections, '', reviewed).display, 'inj'), /data-ready-confirm/);
assert.strictEqual(context.__test.compareSnapshot(laterChange, readySections.snapshot, {}).changes, 1);
assert.doesNotMatch(context.__test.render(context.__test.injectionDisplay(laterSections, '', readyRecords, changesDone).display, 'inj'), /vsp-ready-prepared/);
// 삭제·퇴원 후 기준을 갱신해도 준비했던 주사는 남는다.
readySections.snapshot = { checkedAt: readySnapshot.checkedAt, patients: {} };
readySections.previousSnapshot = JSON.parse(JSON.stringify(readySections.snapshot));
readySections.states = { ready: { discharged: true } };
readyView = context.__test.injectionDisplay(readySections, '', readyRecords);
readyHtml = context.__test.render(readyView.display, 'inj');
assert.match(readyHtml, /data-patient-ready="ready" checked/);
assert.match(readyHtml, /data-ready-confirm/);
assert.match(readyHtml, /0.50 mL/);
assert.match(readyHtml, /line-through/);
assert.doesNotMatch(readyHtml, /vsp-ready-now/);
assert.match(readyHtml, />퇴원<\/span>/);
const removedObservation = readyView.observations.get(readyEntry.id);
const acknowledged = JSON.parse(JSON.stringify(readyRecords));
readyView.observations.forEach((observation, id) => { acknowledged[id].signature = observation.signature; });
assert.doesNotMatch(context.__test.render(context.__test.injectionDisplay(readySections, '', acknowledged).display, 'inj'), /data-ready-confirm/);
const reviewedRemoval = context.__test.acknowledgePrepared(readyView, readyRecords);
assert.strictEqual(context.__test.injectionDisplay(readySections, '', reviewedRemoval).display[0].groups.length, 0);
const reappeared = [{ heading:'주사', groups:[] }];
Object.assign(reappeared, { snapshot: readySnapshot, previousSnapshot:readySections.snapshot, states:{} });
assert.match(context.__test.render(context.__test.injectionDisplay(reappeared, '', reviewedRemoval).display, 'inj'), /data-ready-confirm/);
assert.strictEqual(context.__test.filterInjectionSnapshot(readySnapshot, '내일|1').patients.ready.items[0].times[0].hour, 1);
const movedSections = [{ heading: '주사', groups: [] }];
Object.assign(movedSections, { snapshot: JSON.parse(JSON.stringify(readySnapshot)),
  previousSnapshot: JSON.parse(JSON.stringify(readySnapshot)), states: {} });
movedSections.snapshot.patients.ready.items[0].times[0] = { tag: '오늘', hour: 21, order: 21, cancelled: false };
const movedView = context.__test.injectionDisplay(movedSections, '', readyRecords);
const movedHtml = context.__test.render(movedView.display, 'inj');
assert.match(movedHtml, /data-patient-ready="ready" checked/);
assert.match(movedHtml, /data-ready-confirm/);
assert.ok(movedView.observations.get(readyEntry.id).inactive);
const newTimeEntry = [...movedView.entries.values()].find((entry) => entry.time.hour === 21);
assert.ok(!readyRecords[newTimeEntry.id]);
const routeChanged = { ...readyEntry.item, route: 'SC' };
assert.notStrictEqual(context.__test.preparationSignature(routeChanged, readyEntry.time), readyEntry.signature);
const diluted = { ...readyEntry.item, dilution: { valid: true, nsRatio: 1, label: '1:1 희석' } };
assert.notStrictEqual(context.__test.preparationSignature(diluted, readyEntry.time), readyEntry.signature);
const duplicateSnapshot = JSON.parse(JSON.stringify(readySnapshot));
duplicateSnapshot.patients.ready.items.push(JSON.parse(JSON.stringify(duplicateSnapshot.patients.ready.items[0])));
const duplicateEntries = context.__test.preparationEntries(duplicateSnapshot);
assert.strictEqual(new Set(duplicateEntries.map((entry) => entry.id)).size, 4);
const addedSections = [{ heading: '주사', groups: [] }];
const addedSnapshot = JSON.parse(JSON.stringify(readySnapshot));
addedSnapshot.patients.ready.items.push(item('Maropitant', '1mpk', 'SC', [['오늘', 21, 21]], {
  calculation: { volume: .34, text: '0.34 mL', basis: '1 mpk · 10 mg/mL' },
}));
Object.assign(addedSections, { snapshot: addedSnapshot, previousSnapshot: addedSnapshot, states: {} });
const addedView = context.__test.injectionDisplay(addedSections, '', readyRecords);
assert.ok(addedView.display[0].groups[0].prepared);
assert.deepStrictEqual(Array.from(addedView.display[0].groups[0].preparationChanged, Boolean), [false, true]);
assert.strictEqual((context.__test.render(addedView.display, 'inj').match(/data-patient-ready=/g) || []).length, 1);
assert.ok(addedView.display[0].groups[0].readyChanged);
const reviewedAddition = context.__test.acknowledgePrepared(addedView, readyRecords);
assert.doesNotMatch(context.__test.render(context.__test.injectionDisplay(addedSections, '', reviewedAddition).display, 'inj'), /data-ready-confirm/);
const noReady = context.__test.injectionDisplay(addedSections, '', {});
assert.doesNotMatch(context.__test.render(noReady.display, 'inj'), /vsp-treatment-prepared/);

const stored = new Map();
context.localStorage = { getItem: (key) => stored.get(key) ?? null,
  setItem: (key, value) => stored.set(key, value), removeItem: (key) => stored.delete(key) };
assert.strictEqual(context.__test.saveInjectionReview('2026-10-07', readySnapshot, readyRecords), true);
const beforeFailure = [...stored];
context.localStorage.setItem = (key, value) => {
  if (key.startsWith('vetsync-injection-baseline')) throw new Error('Storage full');
  stored.set(key, value);
};
assert.strictEqual(context.__test.saveInjectionReview('2026-10-07', laterChange, reviewed), false);
assert.deepStrictEqual([...stored], beforeFailure);
context.localStorage.setItem = (key, value) => stored.set(key, value);
assert.strictEqual(context.__test.undoInjectionReview('2026-10-07'), true);
assert.deepStrictEqual(JSON.parse([...stored.values()][0]), {});
assert.strictEqual(context.__test.loadReviewHistory('2026-10-07').length, 0);
assert.strictEqual(context.__test.loadReviewState('2026-10-07').redo.length, 1);
assert.strictEqual(context.__test.redoInjectionReview('2026-10-07'), true);
assert.strictEqual(context.__test.loadReviewHistory('2026-10-07').length, 1);
assert.strictEqual(context.__test.loadReviewState('2026-10-07').redo.length, 0);
assert.strictEqual(context.__test.undoInjectionReview('2026-10-07'), true);
assert.strictEqual(context.__test.undoInjectionReview('2026-10-07'), false);
assert.strictEqual(context.__test.loadReviewHistory('2026-10-08').length, 0);
// Undo only the acknowledged records, retaining preparation changes made afterwards.
stored.clear();
assert.ok(context.__test.saveInjectionReview('2026-10-07', readySnapshot, readyRecords));
assert.ok(context.__test.saveInjectionReview('2026-10-07', laterChange, reviewed));
const readyStorageKey = [...stored.keys()].find((key) => key.startsWith('vetsync-prepared-v1:'));
const editedAfterReview = JSON.parse(stored.get(readyStorageKey));
editedAfterReview['@patient:other'] = { pid:'other',completed:true,patient:{pid:'other',items:[]} };
editedAfterReview[readyEntry.id].preparedAt = 'a subsequent preparation edit';
stored.set(readyStorageKey, JSON.stringify(editedAfterReview));
assert.ok(context.__test.undoInjectionReview('2026-10-07'));
const undoneRecords = JSON.parse(stored.get(readyStorageKey));
assert.ok(undoneRecords['@patient:ready'].completed);
assert.ok(undoneRecords['@patient:other'].completed);
assert.strictEqual(undoneRecords[readyEntry.id].preparedAt, 'a subsequent preparation edit');
assert.strictEqual(undoneRecords[readyEntries[1].id].signature, readyRecords[readyEntries[1].id].signature);
assert.ok(context.__test.saveInjectionReview('2026-10-07', null, reviewed, 'individual'));
assert.ok(context.__test.undoInjectionReview('2026-10-07'));
assert.deepStrictEqual(JSON.parse(stored.get(readyStorageKey)), undoneRecords);
assert.ok(context.__test.redoInjectionReview('2026-10-07'));
assert.deepStrictEqual(JSON.parse(stored.get(readyStorageKey)), JSON.parse(JSON.stringify(reviewed)));
assert.ok(context.__test.undoInjectionReview('2026-10-07'));
assert.deepStrictEqual(JSON.parse(stored.get(readyStorageKey)), undoneRecords);
// 되돌리기 기록만 저장되지 않으면 그 기록을 비우고 비교 기준과 준비 기록은 저장한다.
context.localStorage.setItem = (key, value) => {
  if (key.startsWith('vetsync-review-history')) throw new Error('Storage full');
  stored.set(key, value);
};
assert.strictEqual(context.__test.saveInjectionReview('2026-10-07', laterChange, reviewed), true);
assert.deepStrictEqual(JSON.parse(stored.get(readyStorageKey)), JSON.parse(JSON.stringify(reviewed)));
assert.ok(![...stored.keys()].some((key) => key.startsWith('vetsync-review-history')));
context.localStorage.setItem = (key, value) => stored.set(key, value);
for (let n = 0; n < 12; n++) assert.ok(context.__test.saveInjectionReview('2026-10-07', laterChange, reviewed));
assert.strictEqual(context.__test.loadReviewHistory('2026-10-07').length, 10);
assert.strictEqual(context.__test.loadReviewState('2026-10-07').redo.length, 0);
assert.match(context.__test.toHtml('이름 "테스트"'), /&quot;테스트&quot;/);

// 여러 시간 선택: 고른 시간 주사만 보이고, 체크는 고른 시간에만 걸린다.
const tidSnapshot = { checkedAt: '2026-10-07T07:00:00Z', patients: {
  tid: patient('세시간', false, [item('SAM', '22mpk', 'IV', [['오늘', 17, 17], ['오늘', 21, 21], ['내일', 1, 101], ['내일', 9, 109]], {
    calculation: { volume: .5, text: '0.50 mL', basis: '22 mpk · 150 mg/mL' },
  })]),
} };
tidSnapshot.patients.tid.pid = 'tid';
const tidSections = [{ heading: '주사', groups: [] }];
tidSections.snapshot = tidSnapshot;
tidSections.previousSnapshot = JSON.parse(JSON.stringify(tidSnapshot));
tidSections.states = {};
const picked = ['오늘|17', '내일|1', '내일|9'];
const pickedView = context.__test.injectionDisplay(tidSections, picked, {});
assert.deepStrictEqual([...pickedView.display[0].groups[0].preparationRows[0].item.times.map((t) => t.hour)], [17, 1, 9]);
assert.strictEqual(pickedView.display[0].groups[0].prepared, false);
// 17시·1시·9시 것만 뽑았다고 기록된 상태
const tidEntries = context.__test.preparationEntries(JSON.parse(JSON.stringify(tidSnapshot)));
const scoped = Object.fromEntries(tidEntries.filter((entry) => picked.includes(entry.time.tag + '|' + entry.time.hour))
  .map((entry) => [entry.id, JSON.parse(JSON.stringify({ ...entry, patient: { ...entry.patient, items: [] } }))]));
scoped['@patient:tid'] = { pid: 'tid', completed: true, times: picked, patient: { name: '세시간', items: [] } };
const scopedSame = context.__test.injectionDisplay(tidSections, picked, scoped).display[0].groups[0];
assert.strictEqual(scopedSame.prepared, true);
assert.strictEqual(scopedSame.preparedTimes, '');
const scopedSubset = context.__test.injectionDisplay(tidSections, ['내일|9'], scoped).display[0].groups[0];
assert.strictEqual(scopedSubset.prepared, true);
const scopedAll = context.__test.injectionDisplay(tidSections, [], scoped);
const scopedAllGroup = scopedAll.display[0].groups[0];
assert.strictEqual(scopedAllGroup.prepared, false);
assert.strictEqual(scopedAllGroup.preparedTimes, '17시·내일 1시·내일 9시');
const scopedAllHtml = context.__test.render(scopedAll.display, 'inj');
assert.match(scopedAllHtml, /data-patient-ready="tid" aria-label/);
assert.match(scopedAllHtml, /vsp-partial-ready[^>]*>17시·내일 1시·내일 9시 것만 뽑음</);
// 뽑지 않은 21시는 '뽑은 뒤 추가'로 잘못 잡히지 않는다.
assert.doesNotMatch(scopedAllHtml, /data-ready-confirm/);
// 여러 시간대 약물은 줄 전체 대신 이미 뽑은 시간만 회색(✓)으로 표시한다.
assert.doesNotMatch(scopedAllHtml, /vsp-treatment-prepared/);
assert.deepStrictEqual([...scopedAllGroup.drawnTimes[0]], ['17시', '내일 1시', '내일 9시']);
assert.match(scopedAllHtml, /vsp-time-drawn[^>]*>✓17시<\/span>, 21시, <span class="vsp-time-drawn"[^>]*>✓내일 1시<\/span>/);
assert.doesNotMatch(scopedAllHtml, /✓21시/);
assert.match(context.__test.asText(scopedAll.display), /17시\(뽑음\), 21시, 내일 1시\(뽑음\), 내일 9시\(뽑음\)/);
// 전부 뽑은 화면에서는 기존처럼 줄 전체가 회색이고 시간 표시는 따로 붙지 않는다.
assert.doesNotMatch(context.__test.render(context.__test.injectionDisplay(tidSections, picked, scoped).display, 'inj'), /vsp-time-drawn/);
// 아무것도 뽑지 않았으면 표시하지 않는다.
assert.doesNotMatch(context.__test.render(context.__test.injectionDisplay(tidSections, [], {}).display, 'inj'), /vsp-time-drawn/);
const onlyOther = context.__test.injectionDisplay(tidSections, ['오늘|21'], scoped).display[0].groups[0];
assert.strictEqual(onlyOther.prepared, false);
assert.strictEqual(onlyOther.preparedTimes, '17시·내일 1시·내일 9시');
// 전체 변경 확인을 눌러도 뽑지 않은 21시가 준비된 것으로 바뀌지 않는다.
const ackScoped = context.__test.acknowledgePrepared(scopedAll, scoped);
assert.ok(!Object.keys(ackScoped).some((key) => key.includes('오늘|21')));
assert.match(context.__test.asText(scopedAll.display), /\[17시·내일 1시·내일 9시 것만 뽑음\]/);
// 뽑은 뒤 9시가 제외되면 무엇이 바뀌었는지 적는다.
const skippedNine = JSON.parse(JSON.stringify(tidSections));
Object.assign(skippedNine, { snapshot: JSON.parse(JSON.stringify(tidSnapshot)), previousSnapshot: tidSections.previousSnapshot, states: {} });
skippedNine.snapshot.patients.tid.items[0].times[3].cancelled = true;
skippedNine[0].groups = context.__test.compareSnapshot(skippedNine.snapshot, skippedNine.previousSnapshot, {}).normal;
const skippedHtml = context.__test.render(context.__test.injectionDisplay(skippedNine, picked, scoped).display, 'inj');
assert.match(skippedHtml, /vsp-updated-tag[^>]*>\[SAM\]</);
assert.doesNotMatch(skippedHtml, /vsp-change-what|vsp-change-summary|뽑은 뒤 제외/);
// 선택하지 않은 시간의 변경은 따로 알려준다.
const otherHtml = context.__test.render(context.__test.injectionDisplay(skippedNine, ['오늘|21'], scoped).display, 'inj');
assert.match(otherHtml, /vsp-updated-tag[^>]*>\[SAM\]</);

// 체크 켜고 끄기: 고른 시간만 기록하고, 전체로 돌아가면 체크가 풀린 채 뽑은 시간을 알려준다.
const tidFresh = context.__test.injectionDisplay(tidSections, [], {});
const tidPatient = tidSnapshot.patients.tid;
let toggled = context.__test.togglePatientReady({}, 'tid', picked, true, tidFresh.entries.values(), tidPatient, 'T');
assert.deepStrictEqual([...toggled['@patient:tid'].times], picked);
assert.strictEqual(Object.keys(toggled).filter((key) => key !== '@patient:tid').length, 3);
assert.strictEqual(context.__test.injectionDisplay(tidSections, [], toggled).display[0].groups[0].preparedTimes, '17시·내일 1시·내일 9시');
toggled = context.__test.togglePatientReady(toggled, 'tid', ['오늘|21'], true, tidFresh.entries.values(), tidPatient, 'T');
// 시간을 골라 모두 뽑아도 뽑은 시간을 적어 둔다. 지금 있는 시간은 모두 덮으니 체크로 보인다.
assert.deepStrictEqual([...toggled['@patient:tid'].times].sort(), ['내일|1', '내일|9', '오늘|17', '오늘|21']);
assert.strictEqual(context.__test.injectionDisplay(tidSections, [], toggled).display[0].groups[0].prepared, true);
toggled = context.__test.togglePatientReady(toggled, 'tid', ['내일|1'], false, tidFresh.entries.values(), tidPatient, 'T');
assert.deepStrictEqual([...toggled['@patient:tid'].times].sort(), ['내일|9', '오늘|17', '오늘|21']);
assert.ok(!Object.keys(toggled).some((key) => key.includes('내일|1')));
toggled = context.__test.togglePatientReady(toggled, 'tid', [], false, tidFresh.entries.values(), tidPatient, 'T');
assert.strictEqual(Object.keys(toggled).length, 0);

// 체중·주사제 변화 요약
const before = { patients: { w: { ...patient('체중', false, [
  item('SAM', '22mpk', 'IV', [['오늘', 17, 17]], { calculation: { volume: .5, text: '0.50 mL' } }),
  item('Famo', '1mpk', 'IV', [['오늘', 21, 21]]),
]), weight: '5 kg' } } };
const after = { patients: { w: { ...patient('체중', false, [
  item('SAM', '20mpk', 'SC', [['오늘', 17, 17], ['내일', 9, 109]], { calculation: { volume: .6, text: '0.60 mL' } }),
  item('Cerenia', '1mpk', 'SC', [['오늘', 18, 18]]),
]), weight: '6 kg' } } };
const weightDrug = context.__test.compareSnapshot(after, before, {}).normal[0].changeSummary;
assert.deepStrictEqual([...weightDrug], ['체중 변경', '주사제 추가', 'SAM']);
assert.match(context.__test.asText([{ heading: '주사', groups: context.__test.compareSnapshot(after, before, {}).normal }]),
  /\[체중 변경 · 주사제 추가 · SAM\]/);
// 체중 때문에 mL만 바뀐 약은 [변경] 칸에 적지 않는다. mpk가 바뀌면 약 이름을 적는다.
const weightOnly = { patients: { w: { ...after.patients.w, items: [
  item('SAM', '22mpk', 'IV', [['오늘', 17, 17]], { calculation: { volume: .6, text: '0.60 mL' } }),
  item('Famo', '1mpk', 'IV', [['오늘', 21, 21]]),
] } } };
assert.deepStrictEqual([...context.__test.compareSnapshot(weightOnly, before, {}).normal[0].changeSummary], ['체중 변경']);
// 메모는 복사 글에 함께 들어간다.
assert.match(context.__test.asText([{ heading: '주사', groups: [{ title: '뽀삐 (5 kg)', cage: 'A1', body: ['SAM'], memo: '밥 안 먹음\n구토 1회' }] }]),
  /뽀삐 \(5 kg\) A1\n  메모: 밥 안 먹음 \/ 구토 1회\n  SAM/);

// 저장 공간: 지난 날짜의 패널 기록과 예전 키만 지우고, VetSync 화면 키와 오늘 기록은 남긴다.
{
  const pad2 = (n) => String(n).padStart(2, '0');
  const dayText = (offset) => { const d = new Date(); d.setDate(d.getDate() + offset); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); };
  const today = dayText(0), yesterday = dayText(-1), old = dayText(-5), older = dayText(-20);
  // 키 목록·크기 제한을 흉내 내는 저장소. 제한을 넘으면 브라우저처럼 QuotaExceededError를 던진다.
  const quotaStorage = (limit) => {
    const map = new Map();
    const size = () => [...map].reduce((sum, [k, v]) => sum + k.length + v.length, 0);
    return { map,
      get length() { return map.size; }, key: (i) => [...map.keys()][i] ?? null,
      getItem: (k) => map.has(k) ? map.get(k) : null, removeItem: (k) => { map.delete(k); },
      setItem: (k, v) => {
        const before = map.get(k);
        map.set(k, String(v));
        if (size() > limit) {
          if (before === undefined) map.delete(k); else map.set(k, before);
          const error = new Error('quota'); error.name = 'QuotaExceededError'; throw error;
        }
      } };
  };
  const big = 'x'.repeat(2000);
  const fill = (storage) => {
    storage.map.set('auth-storage', JSON.stringify({ state: { token: big } }));
    storage.map.set('hospital-context', JSON.stringify({ state: { hospitalId: 7 } }));
    storage.map.set('vetsync-injection-baseline-v1:7:2026-09-13', big);
    storage.map.set('vetsync-manual-dose-v1:7:p1:sam', '0.5');
    storage.map.set('vetsync-injection-baseline-v3:7:' + older, big);
    storage.map.set('vetsync-injection-baseline-v3:7:' + yesterday, big);
    storage.map.set('vetsync-injection-baseline-v3:7:' + today, big);
    storage.map.set('vetsync-prepared-v1:7:' + old, big);
    storage.map.set('vetsync-prepared-v1:7:' + today, '{"@patient:p1":{"pid":"p1","completed":true,"patient":{}}}');
    storage.map.set('vetsync-preparation-archive-v1:7:' + older, big);
    storage.map.set('vetsync-preparation-archive-v1:7:' + old, big);
    storage.map.set('vetsync-preparation-archive-v1:7:' + yesterday, big);
    storage.map.set('vetsync-review-history-v1:7', JSON.stringify({ date: older, entries: [], redo: [] }));
    storage.map.set('vetsync-drug-concentrations-v1', '{"SAM":{"value":150,"unit":"mg"}}');
  };
  const quota = quotaStorage(1e9);
  context.localStorage = quota;
  fill(quota);
  context.__test.prunePanelStorage(0);
  assert.deepStrictEqual([...quota.map.keys()].sort(), ['auth-storage', 'hospital-context',
    'vetsync-drug-concentrations-v1', 'vetsync-injection-baseline-v3:7:' + today, 'vetsync-injection-baseline-v3:7:' + yesterday,
    'vetsync-prepared-v1:7:' + today, 'vetsync-preparation-archive-v1:7:' + old, 'vetsync-preparation-archive-v1:7:' + yesterday].sort());

  // 공간이 꽉 찼을 때 준비 기록을 저장하면 오래된 패널 기록을 지우고 다시 저장한다(알림 없이 성공).
  const sizing = quotaStorage(1e9);
  fill(sizing);
  context.localStorage = sizing;
  const filled = context.__test.storageUsage().total;
  assert.ok(context.__test.storageUsage().panel < filled);
  const readyValue = JSON.stringify({ '@patient:p1': { pid: 'p1', completed: true, patient: {} }, '@patient:p2': { pid: 'p2', completed: true, patient: {} } });
  const reviewToday = JSON.stringify({ date: today, entries: [{ kind: 'bulk', beforeBaseline: null, afterBaseline: big, readyChanges: {} }], redo: [] });
  const roomy = quotaStorage(filled + 100);
  fill(roomy);
  roomy.map.set('vetsync-review-history-v1:7', reviewToday);
  context.localStorage = roomy;
  const archiveValue = JSON.stringify({ a: big });
  assert.strictEqual(context.__test.writeReviewStorage([
    ['vetsync-prepared-v1:7:' + today, readyValue],
    ['vetsync-preparation-archive-v1:7:' + today, archiveValue],
  ]), true);
  assert.strictEqual(roomy.map.get('vetsync-prepared-v1:7:' + today), readyValue);
  assert.strictEqual(roomy.map.get('vetsync-preparation-archive-v1:7:' + today), archiveValue);
  assert.strictEqual(roomy.map.get('vetsync-injection-baseline-v3:7:' + today), big);
  assert.strictEqual(roomy.map.get('vetsync-review-history-v1:7'), reviewToday);
  assert.ok(roomy.map.has('auth-storage') && roomy.map.has('hospital-context') && roomy.map.has('vetsync-drug-concentrations-v1'));
  assert.ok(!roomy.map.has('vetsync-preparation-archive-v1:7:' + older));
  // 그래도 모자라면 되돌리기 기록과 지난 보관본까지 줄여서 저장한다.
  const squeezed = quotaStorage(filled - 6500);
  fill(squeezed);
  squeezed.map.set('vetsync-review-history-v1:7', reviewToday);
  context.localStorage = squeezed;
  assert.strictEqual(context.__test.writeReviewStorage([['vetsync-prepared-v1:7:' + today, readyValue]]), true);
  assert.strictEqual(squeezed.map.get('vetsync-prepared-v1:7:' + today), readyValue);
  assert.ok(squeezed.map.has('auth-storage') && squeezed.map.has('vetsync-injection-baseline-v3:7:' + today));
  // 공간이 아무리 부족해도 VetSync 키와 오늘 기록은 지우지 않고, 저장 실패만 알린다.
  const full = quotaStorage(0);
  fill(full);
  context.localStorage = full;
  assert.strictEqual(context.__test.writeReviewStorage([['vetsync-prepared-v1:7:' + today, readyValue]]), false);
  assert.ok(full.map.has('auth-storage') && full.map.has('hospital-context') && full.map.has('vetsync-injection-baseline-v3:7:' + today));
  assert.ok(full.map.get('vetsync-prepared-v1:7:' + today).includes('@patient:p1'));
  assert.ok(![...full.map.keys()].some((key) => key.startsWith('vetsync-preparation-archive-v1:')));
  assert.ok(!full.map.has('vetsync-review-history-v1:7'));

  // 개별 변경 확인은 전후 기준 목록이 같으므로 한 번만 저장하고, 불러올 때 되살린다.
  const compact = quotaStorage(1e9);
  compact.map.set('hospital-context', JSON.stringify({ state: { hospitalId: 7 } }));
  compact.map.set('vetsync-injection-baseline-v3:7:' + today, big);
  context.localStorage = compact;
  assert.ok(context.__test.saveInjectionReview(today, null, { '@patient:p1': { pid: 'p1', completed: true, patient: {} } }, 'individual'));
  assert.strictEqual(compact.map.get('vetsync-review-history-v1:7').split(big).length - 1, 1);
  const [entry] = context.__test.loadReviewHistory(today);
  assert.strictEqual(entry.afterBaseline, big);
  assert.strictEqual(entry.beforeBaseline, big);
  assert.ok(context.__test.undoInjectionReview(today));
}

// 그날 처음 확인할 때 전날 이전 인계 메모만 한 번 지운다. 오늘 쓴 메모는 남는다.
{
  const pad2 = (n) => String(n).padStart(2, '0');
  const dayOf = (d) => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  const now = new Date();
  const today = dayOf(now);
  const yesterdayAt = new Date(now.getTime() - 26 * 3600 * 1000).toISOString();
  const store = new Map([['hospital-context', JSON.stringify({ state: { hospitalId: 7 } })]]);
  context.localStorage = { get length() { return store.size; }, key: (i) => [...store.keys()][i] ?? null,
    getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  assert.ok(context.__test.saveMemo('p1', '오늘 메모', '마리'));
  const memos = JSON.parse(store.get('vetsync-handoff-memo-v1:7'));
  memos.old1 = { text: '5시만', at: yesterdayAt, name: '쪼코' };
  memos.old2 = { text: '아침 채혈', at: yesterdayAt };
  store.set('vetsync-handoff-memo-v1:7', JSON.stringify(memos));
  // 예전 버전으로 이미 첫 확인을 했어도(기준 목록이 있어도) 그날 처음 보면 정리한다.
  assert.strictEqual(context.__test.resetMemosForDay(today), 2);
  assert.deepStrictEqual(Object.keys(JSON.parse(store.get('vetsync-handoff-memo-v1:7'))), ['p1']);
  assert.strictEqual(store.get('vetsync-handoff-memo-reset-v1:7'), today);
  assert.strictEqual(context.__test.resetMemosForDay(today), 0);
  assert.match(store.get('vetsync-handoff-memo-v1:7'), /오늘 메모/);
  // 다음 날이 되면 오늘 메모도 지운다.
  const tomorrow = dayOf(new Date(now.getTime() + 26 * 3600 * 1000));
  assert.strictEqual(context.__test.resetMemosForDay(tomorrow), 1);
  assert.strictEqual(store.get('vetsync-handoff-memo-v1:7'), undefined);
  // 메모는 적은 환자 이름과 다른 환자에게 보이지 않는다(이름 없는 예전 메모는 그대로 보인다).
  const saved = { p9: { text: '5시만', at: now.toISOString(), name: '마리' }, p8: { text: '금식', at: now.toISOString() } };
  assert.strictEqual(context.__test.memoFor(saved, { pid: 'p9', sortName: '마리' }).text, '5시만');
  assert.strictEqual(context.__test.memoFor(saved, { pid: 'p9', sortName: '초코' }), null);
  assert.strictEqual(context.__test.memoFor(saved, { pid: 'p8', sortName: '누구' }).text, '금식');
  assert.strictEqual(context.__test.memoFor(saved, { pid: 'p7', sortName: '마리' }), null);
}

// 같은 약이 두 줄(Cef 2mpk, Cef 1mpk)일 때 한 줄을 지우면 남은 줄 순번이 당겨져 지운 줄 번호와 겹쳤다.
// 그래서 지운 줄의 [정리 완료]가 체크되지 않고 [변경 확인]을 눌러도 줄이 남았다.
{
  const T = context.__test;
  const cef = (dose, hours) => item('Cef', dose, 'IV', hours.map((h) => ['오늘', h, h]), { calculation: { volume: .5, text: dose } });
  const before = { checkedAt: '2026-10-07T06:00:00Z', patients: { two: patient('two', false, [cef('2mpk', [9, 13, 17]), cef('1mpk', [13, 17, 9])]) } };
  const after = { checkedAt: '2026-10-07T08:00:00Z', patients: { two: patient('two', false, [cef('1mpk', [13, 17, 9])]) } };
  const sectionsFor = (now, base) => { const s = [{ heading: '주사', groups: [] }]; s.snapshot = now; s.previousSnapshot = base; s.states = {}; return s; };
  const first = T.injectionDisplay(sectionsFor(before, before), '', {});
  let records = T.togglePatientReady({}, 'two', [], true, first.entries.values(), before.patients.two);
  const sections = sectionsFor(after, before);
  const confirmIds = (recs, checks = {}, sel = '') => Array.from(T.render(T.injectionDisplay(sections, sel, recs, checks).display, 'inj')
    .matchAll(/data-ready-confirm="([^"]+)"/g), (m) => JSON.parse(decodeURIComponent(m[1])));
  const view = T.injectionDisplay(sections, '', records);
  // 남은 1mpk 줄은 바뀐 게 없으니 지운 2mpk 줄만 [정리 완료] 대상이다.
  assert.deepStrictEqual(confirmIds(records).map((ids) => ids.length), [3]);
  const removedIds = confirmIds(records)[0];
  assert.ok(removedIds.every((id) => !view.entries.has(id)));
  const checks = T.setChangeReady(T.injectionDisplay(sections, '', records, {}), {}, removedIds, true);
  assert.match(T.render(T.injectionDisplay(sections, '', records, checks).display, 'inj'), /data-change-prepared="[^"]+"[^>]+checked/);
  const acked = T.acknowledgePrepared(T.injectionDisplay(sections, '', records), records, removedIds);
  assert.strictEqual(confirmIds(acked).length, 0);
  // 시간을 골라 본 상태에서도 [변경 확인]이 그 시간 줄을 지운다.
  const sel = ['오늘|13'];
  const selIds = confirmIds(records, {}, sel);
  assert.strictEqual(selIds.length, 1);
  assert.strictEqual(confirmIds(T.acknowledgePrepared(T.injectionDisplay(sections, sel, records), records, selIds[0]), {}, sel).length, 0);
  // 전체 확인 뒤 저장한 기준 목록으로 다시 비교해도 남은 1mpk 줄이 지워진 것처럼 되살아나지 않는다.
  const base = T.alignedBaseline(after, before);
  const all = T.acknowledgePrepared(T.injectionDisplay(sections, '', records), records);
  const html = T.render(T.injectionDisplay(sectionsFor(after, base), '', all).display, 'inj');
  assert.doesNotMatch(html, /data-ready-confirm|data-change-prepared/);
  assert.match(html, /data-patient-ready="two" checked/);
}

// 5시 주사만 고른 채 체크했는데 그때 환자에게 5시 주사뿐이면 기록에 시간이 빠져 '전체 뽑음'이 됐다.
// 그래서 나중에 21시 주사가 추가되면 그것까지 뽑은 것으로 보이고 '17시 것만 뽑음' 표시가 사라졌다.
{
  const T = context.__test;
  const one = (drug, hours) => item(drug, '1mpk', 'IV', hours.map((h) => ['오늘', h, h]), { calculation: { volume: .5, text: '0.5 mL' } });
  const before = { checkedAt: '2026-10-07T06:00:00Z', patients: { five: patient('five', false, [one('SAM', [17])]) } };
  const after = { checkedAt: '2026-10-07T08:00:00Z', patients: { five: patient('five', false, [one('SAM', [17]), one('Maro', [21])]) } };
  const sectionsFor = (now, base) => { const s = [{ heading: '주사', groups: [] }]; s.snapshot = now; s.previousSnapshot = base; s.states = {}; return s; };
  const fresh = T.injectionDisplay(sectionsFor(before, before), [], {});
  const records = T.togglePatientReady({}, 'five', ['오늘|17'], true, fresh.entries.values(), before.patients.five);
  assert.deepStrictEqual([...records['@patient:five'].times], ['오늘|17']);
  assert.strictEqual(T.injectionDisplay(sectionsFor(before, before), [], records).display[0].groups[0].prepared, true);
  const later = T.injectionDisplay(sectionsFor(after, before), [], records).display[0].groups[0];
  assert.strictEqual(later.prepared, false);
  assert.strictEqual(later.preparedTimes, '17시');
  assert.match(T.render(T.injectionDisplay(sectionsFor(after, before), [], records).display, 'inj'), /17시 것만 뽑음/);
}

context.__test.yesterdayWeights('2026-09-12', ['previous-weight']).then((weights) => {
  assert.strictEqual(weights.get('previous-weight'), '5.15 kg');
  console.log('VetSync 변경 비교 테스트 통과');
});
