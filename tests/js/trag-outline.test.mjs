import test from 'node:test';
import assert from 'node:assert/strict';
import { isLightColor, outlineStyle, OUTLINE_EXTRA } from '../../static/js/trag-outline.js';

test('svijetla boja dobija tamni obrub, ostale bijeli', () => {
  assert.equal(isLightColor('#ffffff'), true);
  assert.equal(isLightColor('#ffeb3b'), true);
  assert.equal(isLightColor('#2f7dff'), false);
  assert.equal(outlineStyle({ color: '#ffffff', weight: 4 }).color, '#111827');
  assert.equal(outlineStyle({ color: '#ff5a1f', weight: 4 }).color, '#ffffff');
});

test('obrub je deblji od linije i ne hvata dodir', () => {
  const o = outlineStyle({ color: '#2f7dff', weight: 6, dashArray: '6 8' });
  assert.equal(o.weight, 6 + OUTLINE_EXTRA);
  assert.equal(o.interactive, false);
  assert.equal(o.dashArray, '6 8');
});
