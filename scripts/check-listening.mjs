import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const file = path => new URL(path, import.meta.url);
const script = readFileSync(file('../listening.js'), 'utf8');
const blankSelection = script.slice(script.indexOf('const stop='), script.indexOf('function seek'));
const blanks = runInNewContext(blankSelection + '\nblanks');
const loadExams = grade => {
  const page = readFileSync(file(`../grade${grade}/index.html`), 'utf8');
  return JSON.parse(page.match(/window\.EXAMS=(\[.*?\]);?<\/script>/s)[1]);
};

const expectedDates = [
  '2023-03', '2023-06', '2023-09', '2023-11',
  '2024-03', '2024-06', '2024-09', '2024-10',
  '2025-03', '2025-06', '2025-09', '2025-10',
  '2026-03', '2026-06', '2026-09', '2026-10',
];
const grade2 = loadExams(2);
assert.deepEqual(grade2.map(exam => exam.date), expectedDates);
const questionKeys = Array.from({ length: 16 }, (_, index) => String(index + 1));
const stats = [];
for (const exam of grade2) {
  assert.deepEqual(Object.keys(exam.questions), questionKeys, exam.id);
  for (const [question, rows] of Object.entries(exam.questions)) {
    assert.ok(rows.length > 0, `${exam.id} / ${question}`);
    assert.ok(rows.every(row => row.text.trim()), `${exam.id} / ${question}`);
  }
  const rows = Object.values(exam.questions).flat();
  const missing = rows.filter(({ text, ko }) =>
    !ko?.trim() || !/[가-힣]/.test(ko) || text.trim() === ko.trim() ||
    /직접 작성한 한국어 해석|해석 준비 중|해석 미등록|번역 예정|\b(?:TODO|TBD)\b/iu.test(ko));
  stats.push({
    회차: exam.date,
    전체: rows.length,
    해석: rows.length - missing.length,
    누락: missing.length,
  });
}
console.table(stats);
assert.ok(stats.every(row => row.누락 === 0), '고2 한국어 해석 누락');

const words = new Set();
for (const exam of [...loadExams(1), ...grade2]) {
  for (const row of Object.values(exam.questions).flat()) {
    for (const [word] of blanks(row.text)) words.add(word.toLowerCase());
  }
}
for (const word of words) {
  const audio = statSync(file(`../media/pronunciation/${word}.mp3`), { throwIfNoEntry: false });
  assert.ok(audio?.size > 0, `발음 MP3 누락: ${word}`);
}
console.log(`고1·고2 빈칸 발음 MP3 ${words.size}개 확인`);
