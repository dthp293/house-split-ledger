// In-memory stand-in for Google Sheets, shared by the server tests and the page tests.
const assert = require('node:assert/strict');

const cell = (v) => (v === undefined || v === null ? '' : v);

// Like Sheets: text with a leading apostrophe is stored without it, and text starting with
// = + - @ would become a formula, which the app must never write.
function write(v) {
  if (typeof v === 'string' && v.startsWith("'")) return v.slice(1);
  if (typeof v === 'string' && /^[=+\-@]/.test(v)) throw new Error('would run as a formula: ' + v);
  return cell(v);
}

class FakeSheet {
  constructor(name) {
    this.name = name;
    this.rows = [];
    this.failDeleteAfter = Infinity; // simulate Google stopping the script during a settle
    this.maxRows = 1000; // rows in the grid, like a new Google Sheet
    this.frozen = 0;
    this.checkboxRows = new Set(); // rows of columns F–H that got checkbox validation
    this.boldRows = new Set();
    this.groups = []; // row groups: { start, n, collapsed }
  }
  getMaxRows() {
    return this.maxRows;
  }
  getMaxColumns() {
    return 26;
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
      return this.getRange(top, col(m[1]), (m[4] ? Number(m[4]) : this.maxRows) - top + 1, col(m[3]) - col(m[1]) + 1);
    }
    const rows = this.rows;
    const sheet = this;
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
        assert.deepEqual([c, nc], [6, 3]);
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
  getRowGroup(row, depth) {
    assert.equal(depth, 1);
    const g = this.groups.find((x) => x.start <= row && row < x.start + x.n);
    return g ? { expand: () => (g.collapsed = false), collapse: () => (g.collapsed = true) } : null;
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
