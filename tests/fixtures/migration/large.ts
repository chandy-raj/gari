export function diigoFixture(count: number) {
  const records = Array.from(
    { length: count },
    (_, i) =>
      `https://example.org/${i},Title ${i},Description ${i},"books, tag${i}",Highlight ${i},Note ${i}`,
  );
  return ['URL,Title,Description,Tags,Highlights,Sticky notes', ...records].join('\r\n');
}
