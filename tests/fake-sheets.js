// In-memory stand-in for Google Sheets, shared by the server tests and the page tests.
const assert = require('node:assert/strict');

const cell = (v) => (v === undefined || v === null ? '' : v);

// Like Sheets: text with a leading apostrophe is stored without it, and text starting with
// = + - @ would become a formula, which the app must never write.
function write(v) {
  if (typeof v === 'string' && v.startsWith("'")) return v.slice(1);
  if (typeof v === 'string' && /^[=+\-@]/.test(v)) throw new Error('would run as a formula: ' + v);
  if (typeof v === 'string' && /^\s*([\d.,/:\s-]*\d[\d.,/:\s-]*%?|true|false)\s*$/i.test(v)) {
    throw new Error('Sheets would turn this text into a number, date or checkbox: ' + v);
  }
  return cell(v);
}

class FakeSheet {
  constructor(name) {
    this.name = name;
    this.rows = [];
    this.failDeleteAfter = Infinity; // simulate Google stopping the script during a settle
    this.maxRows = 1000; // rows in the grid, like a new Google Sheet
    this.maxColumns = 26;
    this.frozen = 0;
    this.checkboxRows = new Set(); // rows of columns F–H that got checkbox validation
    this.boldRows = new Set();
    this.groups = []; // row groups: { start, n, collapsed }
  }
  getMaxRows() {
    return this.maxRows;
  }
  getMaxColumns() {
    return this.maxColumns;
  }
  getFrozenRows() {
    return this.frozen;
  }
  // Like Sheets: rows below move down, with their bold rows and groups.
  insertRowsAfter(after, n) {
    assert.ok(after <= this.maxRows);
    this.maxRows += n;
    if (after < this.rows.length) this.rows.splice(after, 0, ...Array.from({ length: n }, () => []));
    this.boldRows = new Set([...this.boldRows].map((r) => (r > after ? r + n : r)));
    this.groups.forEach((g) => {
      if (g.start > after) g.start += n;
    });
  }
  insertColumnsAfter(after, n) {
    assert.equal(after, this.maxColumns, 'the app only adds columns at the right edge');
    this.maxColumns += n;
  }
  hideColumns(c) {
    this.hidden = c;
  }
  getName() {
    return this.name;
  }
  getLastRow() {
    return this.rows.length;
  }
  getRange(r, c, nr = 1, nc = 1) {
    // A1 notation, also open-ended like "A1:I" (to the last row of the grid).
    if (typeof r === 'string') {
      const m = /^([A-Z])(\d+):([A-Z])(\d*)$/.exec(r);
      assert.ok(m, 'unsupported A1 range ' + r);
      const col = (x) => x.charCodeAt(0) - 64;
      const top = Number(m[2]);
      // Worked out here rather than by calling getRange again, which would count as two calls.
      [r, c, nr, nc] = [top, col(m[1]), (m[4] ? Number(m[4]) : this.maxRows) - top + 1, col(m[3]) - col(m[1]) + 1];
    }
    const rows = this.rows;
    const sheet = this;
    // Stricter than Sheets may be: the app must not count on reading cells that don't exist.
    if (r - 1 + nr > this.maxRows || c - 1 + nc > this.maxColumns) {
      throw new Error('The coordinates of the range are outside the dimensions of the sheet.');
    }
    return {
      getValues() {
        const out = [];
        for (let i = 0; i < nr; i++) {
          const row = [];
          for (let j = 0; j < nc; j++) row.push(cell((rows[r - 1 + i] || [])[c - 1 + j]));
          out.push(row);
        }
        return out;
      },
      setValues(values) {
        // Like Sheets: writing past the last row of the grid fails.
        assert.ok(r - 1 + values.length <= sheet.maxRows, 'range is outside the grid');
        if (sheet.failSetValues) throw new Error('Service Spreadsheets timed out');
        values.forEach((row, i) => {
          rows[r - 1 + i] = rows[r - 1 + i] || [];
          row.forEach((x, j) => {
            rows[r - 1 + i][c - 1 + j] = write(x);
          });
        });
      },
      setValue(x) {
        this.setValues([[x]]);
      },
      // Like Sheets: a new group of rows at depth 1; groups next to each other would merge, so refuse that.
      shiftRowGroupDepth(d) {
        assert.equal(d, 1);
        assert.ok(!sheet.groups.some((g) => g.start <= r + nr && r <= g.start + g.n), 'group touches another group');
        sheet.groups.push({ start: r, n: nr, collapsed: false });
        sheet.groupCalls = (sheet.groupCalls || 0) + 1;
        return this;
      },
      getValue() {
        return this.getValues()[0][0];
      },
      clearDataValidations() {},
      setDataValidation(rule) {
        if (sheet.failValidation) throw new Error('Exceeded maximum execution time');
        assert.equal(rule, 'checkbox');
        // Exactly the columns headed "… dùng".
        const use = rows[0].slice(5).findIndex((h) => !/ (không )?dùng$/.test(String(cell(h))));
        assert.deepEqual([c, nc], [6, use < 0 ? rows[0].length - 5 : use]);
        for (let i = 0; i < nr; i++) sheet.checkboxRows.add(r + i);
      },
    };
  }
  appendRow(row) {
    this.rows.push(row.map(write));
    this.maxRows = Math.max(this.maxRows, this.rows.length);
  }
  deleteRow(i) {
    if (this.failDeleteAfter-- <= 0) throw new Error('Exceeded maximum execution time');
    // Like Sheets: the grid shrinks, and the last non-frozen row cannot be deleted.
    if (this.maxRows - 1 <= this.frozen) throw new Error('It is not possible to delete all non-frozen rows.');
    this.rows.splice(i - 1, 1);
    this.maxRows--;
  }
  setFrozenRows(n) {
    this.frozen = n;
  }
  // Like Sheets: clear() keeps the row groups.
  clear() {
    this.rows = [];
    this.boldRows = new Set();
  }
  deleteRows(start, n) {
    if (this.failDeleteAfter-- <= 0) throw new Error('Exceeded maximum execution time');
    // Like Sheets: the grid shrinks, and every non-frozen row cannot be deleted at once.
    if (n >= this.maxRows - this.frozen) throw new Error('It is not possible to delete all non-frozen rows.');
    assert.ok(start >= 1 && start + n - 1 <= this.maxRows);
    this.rows.splice(start - 1, n);
    this.maxRows -= n;
    this.groups = this.groups.filter((g) => g.start + g.n - 1 < start);
  }
  setRowGroupControlPosition(p) {
    this.groupControl = p;
  }
  collapseAllRowGroups() {
    this.groups.forEach((g) => (g.collapsed = true));
  }
  groupAt(row) {
    if (row > this.maxRows) throw new Error('Those rows are out of bounds.');
    return this.groups.find((x) => x.start <= row && row < x.start + x.n);
  }
  getRowGroupDepth(row) {
    return this.groupAt(row) ? 1 : 0;
  }
  // Like Sheets: asking for a group that isn't there is an error.
  getRowGroup(row, depth) {
    assert.equal(depth, 1);
    const g = this.groupAt(row);
    if (!g) throw new Error('A row group does not exist at row ' + row + '.');
    return { expand: () => (g.collapsed = false), collapse: () => (g.collapsed = true) };
  }
  // Only whole rows such as 'A3:F3' are used by the app.
  getRangeList(a1s) {
    const sheet = this;
    return {
      setFontWeight(w) {
        assert.equal(w, 'bold');
        a1s.forEach((a1) => {
          const m = /^A(\d+):F\1$/.exec(a1);
          assert.ok(m, a1);
          sheet.boldRows.add(+m[1]);
        });
      },
    };
  }
  getProtections(type) {
    assert.equal(type, 'SHEET');
    return this.protections || [];
  }
  protect() {
    const pr = { warningOnly: false, description: '' };
    pr.setDescription = (d) => ((pr.description = d), pr);
    pr.setWarningOnly = (w) => ((pr.warningOnly = w), pr);
    this.protections = (this.protections || []).concat([pr]);
    return pr;
  }
  setName(n) {
    assert.ok(!this.book[n], 'a sheet named ' + n + ' already exists');
    delete this.book[this.name];
    this.book[n] = this;
    this.name = n;
  }
}

module.exports = { FakeSheet, cell, write };
