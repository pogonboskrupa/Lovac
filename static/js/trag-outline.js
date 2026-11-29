// Obrub linije traga: svijetla linija dobija tamni obrub, ostale bijeli, pa se trag vidi na svakoj podlozi.

const hexToRgb = (hex) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

export function isLightColor(hex) {
  const rgb = hexToRgb(hex);
  if (!rgb) return false;
  return (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255 > 0.7;
}

export const OUTLINE_EXTRA = 4;

export function outlineStyle(style) {
  const light = isLightColor(style.color);
  return {
    color: light ? '#111827' : '#ffffff',
    weight: (style.weight || 4) + OUTLINE_EXTRA,
    opacity: light ? 0.75 : 0.9,
    lineCap: 'round',
    lineJoin: 'round',
    interactive: false,
    dashArray: style.dashArray,
    className: 'tr-obrub',
  };
}

// Dodaje obrub ISPOD linije (prvo se crta obrub) i vraća obje.
export function addOutlined(L, latlngs, style, group) {
  const casing = L.polyline(latlngs, outlineStyle(style)).addTo(group);
  const line = L.polyline(latlngs, { lineCap: 'round', lineJoin: 'round', ...style }).addTo(group);
  return { casing, line };
}
