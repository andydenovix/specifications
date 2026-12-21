import React, { useState, useEffect, useRef } from 'react';
import FilterControls from './FilterControls';

const mdLink = /^\[([^\]]+)\]\((https?:\/\/[^)]+)\)$/;
const bareUrl = /^(https?:\/\/)?[\w-]+(\.[\w-]+)+(\/\S*)?$/;

function renderCell(value) {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'object' && value.l) {
    return <a href={value.l} target="_blank" rel="noreferrer">{value.v || value.l}</a>;
  }
  const str = typeof value === 'object' ? (value.v || '') : value;
  if (!str) return '—';
  const md = mdLink.exec(str.trim());
  if (md) return <a href={md[2]} target="_blank" rel="noreferrer">{md[1]}</a>;
  const v = str.trim();
  if (bareUrl.test(v)) {
    const href = /^https?:\/\//.test(v) ? v : `https://${v}`;
    return <a href={href} target="_blank" rel="noreferrer">{v}</a>;
  }
  return str;
}

export default function SpecMatrix({
  allProducts,
  headers,
  featureLabel,
  activeTab,
  lockToTab,
  currentTabs,
  setActiveTab,
  navigateTo,
  groupedCategories,
  activeSortedCategories,
  hiddenItems,
  productMetadata = {},
  utmParams = {},
  isEmbed = false,
}) {
  const [filterModes, setFilterModes] = useState([]);
  const [filterThroughput, setFilterThroughput] = useState('all');
  const [filterOptics, setFilterOptics] = useState([]);
  const [filterMag, setFilterMag] = useState('all');
  const [lastTab, setLastTab] = useState(activeTab);

  // Reset filters synchronously during render when the tab changes (avoids setState-in-effect).
  if (lastTab !== activeTab) {
    setLastTab(activeTab);
    setFilterModes([]);
    setFilterThroughput('all');
    setFilterOptics([]);
    setFilterMag('all');
  }

  // Report rendered height to parent iframe on mount and tab change.
  // Skipped in embed mode where the content lives in the page's own scroll context.
  useEffect(() => {
    if (isEmbed) return;
    const reportHeight = () => {
      const height = document.documentElement.scrollHeight || document.body.scrollHeight;
      window.parent.postMessage({ type: 'RESIZE_IFRAME', height }, 'https://www.denovix.com');
    };
    reportHeight();
    const observer = new ResizeObserver(reportHeight);
    observer.observe(document.body);
    return () => observer.disconnect();
  }, [activeTab, isEmbed]);

  // The sticky header row only sticks if the table's own box scrolls vertically, so give it a
  // max height. Not when this page is itself inside an auto-resizing iframe (the iframe grows to
  // fit the content, so a height tied to its viewport would keep shrinking).
  const inIframe = typeof window !== 'undefined' && window.self !== window.top;
  const fixedHeader = isEmbed || !inIframe;

  // Category rows stick just below the header row, so they need its height — which varies with
  // long product names and badges, so measure it.
  const theadRef = useRef(null);
  const [headHeight, setHeadHeight] = useState(0);
  useEffect(() => {
    const el = theadRef.current;
    if (!el) return;
    const update = () => setHeadHeight(el.getBoundingClientRect().height);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const visibleProducts = allProducts.filter(product => !hiddenItems[product]);

  const productsToRender = visibleProducts.filter(product => {
    const meta = productMetadata[product] || { type: 'fallback' };
    if (meta.type === 'fallback') return true;

    if (activeTab === 'Spectrophotometers / Fluorometers' && meta.type === 'spec') {
      const capabilities = [...meta.modes, ...meta.optionalModes];
      if (filterModes.length > 0 && !filterModes.every(m => capabilities.includes(m))) return false;
      if (filterThroughput === 'single' && meta.multi) return false;
      if (filterThroughput === 'multi' && !meta.multi) return false;
    }

    if (activeTab === 'Cell Counters' && meta.type === 'counter') {
      if (filterOptics.length > 0) {
        const hasMatch = filterOptics.every(optic => meta.optics?.includes(optic));
        if (!hasMatch) return false;
      }
      if (filterMag === 'standard' && !meta.magnification?.includes('Standard Magnification')) return false;
      if (filterMag === 'high' && !meta.magnification?.includes('High Magnification')) return false;
    }

    return true;
  });

  const isAnyFilterActive = filterModes.length > 0 || filterThroughput !== 'all' || filterOptics.length > 0 || filterMag !== 'all';
  const showFilters = activeTab === 'Spectrophotometers / Fluorometers' || activeTab === 'Cell Counters' || activeTab === 'Squid Pipette';

  // Printing via window.print() on the live document doesn't work reliably when
  // embedded: the widget shares the host page's DOM, so any @media print rules
  // the host page/theme/plugins define can win the cascade and reveal content
  // outside the table. Building a standalone document with just the table sidesteps
  // that entirely — nothing from the host page exists in it to leak into the printout.
  // Uses a hidden iframe rather than window.open(): popup-blocker extensions
  // (mostly disabled in incognito, which is why this worked there but not in a
  // normal window) treat window.open() as a popup and close it instantly.
  const handlePrint = () => {
    const table = document.getElementById('spec-matrix-table');
    if (!table) {
      window.print();
      return;
    }

    const rootStyle = getComputedStyle(document.documentElement);
    const primary = rootStyle.getPropertyValue('--primary-color').trim() || '#0056b3';
    const secondary = rootStyle.getPropertyValue('--secondary-color').trim() || '#f8f9fa';
    const fontColor = rootStyle.getPropertyValue('--font-color').trim() || '#1e293b';
    const headerFontColor = rootStyle.getPropertyValue('--header-font-color').trim() || '#334155';
    const fontFamily = rootStyle.getPropertyValue('--font-family').trim() || 'system-ui, sans-serif';

    // Wide tables (many product columns) get cramped and word-wrap heavily in
    // portrait — switch to landscape automatically once there's more than a
    // handful of columns, rather than making the person printing figure that out.
    const columnCount = table.querySelectorAll('thead th').length;
    const landscape = columnCount > 4;

    // A zero-size iframe has no layout, and some browsers refuse to print it —
    // silently falling back to printing the top-level page instead. Give it a
    // real page-sized box (matching the chosen orientation) and push it
    // off-screen rather than collapsing it.
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.top = '-10000px';
    iframe.style.left = '-10000px';
    iframe.style.width = landscape ? '29.7cm' : '21cm';
    iframe.style.height = landscape ? '21cm' : '29.7cm';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const cleanup = () => {
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    };

    const doc = iframe.contentWindow.document;
    doc.open();
    doc.write(`<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>${activeTab || 'Specification Comparison'}</title>
<style>
  @page { margin: 10mm; size: ${landscape ? 'landscape' : 'portrait'}; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 12px; font-family: ${fontFamily}; color: ${fontColor}; background: #fff; }
  table { width: 100%; border-collapse: collapse; font-size: 8px; line-height: 1.25; }
  th, td { border: 1px solid #cbd5e1; padding: 3px 5px; word-break: break-word; text-align: left; }
  th { color: ${headerFontColor}; background-color: ${secondary}; font-weight: 700; }
  td { color: ${fontColor}; }
  tr.category-row { background-color: #f1f5f9; }
  a { color: ${primary}; }
</style>
</head>
<body>${table.outerHTML}</body>
</html>`);
    doc.close();

    iframe.contentWindow.focus();
    iframe.contentWindow.print();
    setTimeout(cleanup, 1000);
  };

  return (
    <div className="spec-container" style={{ padding: '24px', fontFamily: 'var(--font-family)', color: 'var(--font-color)', background: '#fff', minHeight: isEmbed ? undefined : '100vh' }}>

      <style>{`
        /* --- Sticky header row and first column (the header sticks within .spec-table-scroll) --- */
        /* The -1px / -2px offsets overlap the pinned parts slightly: with collapsed borders the
           browser can otherwise leave a sub-pixel gap that scrolled text shows through. */
        #spec-matrix-table thead th {
          position: sticky;
          top: -1px;
          z-index: 3;
          background-color: var(--secondary-color);
        }
        #spec-matrix-table thead th:first-child {
          left: -1px;
          z-index: 4;
        }
        /* Category rows stick below the header; each one is pushed off by the next. */
        #spec-matrix-table tbody tr.category-row td {
          position: sticky;
          top: calc(var(--spec-head-h, 0px) - 2px);
          z-index: 2;
          background-color: #f1f5f9;
        }
        /* …and the category name stays in view when scrolling sideways. */
        #spec-matrix-table .category-label {
          position: sticky;
          left: 16px;
        }
        #spec-matrix-table tbody tr:not(.category-row) td:first-child {
          position: sticky;
          left: -1px;
          z-index: 1;
          background-color: #fafafa;
          box-shadow: 2px 0 6px -2px rgba(0, 0, 0, 0.06);
        }

        /* --- Row backgrounds (moved out of inline styles so hover can override) --- */
        /* Separate (not collapsed) borders, on the cells: Safari leaves a pinned cell's collapsed
           border behind when it sticks, opening a gap that scrolled text shows through. */
        #spec-matrix-table tbody tr.data-row td {
          border-bottom: 1px solid #e2e8f0;
        }
        #spec-matrix-table tbody tr.data-row {
          background-color: #fff;
        }

        /* --- Row hover --- */
        #spec-matrix-table tbody tr.data-row:hover {
          background-color: #f0f5ff;
        }
        #spec-matrix-table tbody tr.data-row:hover td:first-child {
          background-color: #e8efff;
        }

        /* --- Print ---
           Isolate the widget on print: hide the entire host document (this
           may be a WordPress page, not just this app) and reveal only
           .spec-container, so embedding never bleeds unrelated page content
           into the printout. */
        @media print {
          body * { visibility: hidden !important; }
          .spec-container, .spec-container * { visibility: visible !important; }
          .spec-container { position: absolute !important; left: 0 !important; top: 0 !important; width: 100% !important; }

          .tabs-bar, .visitor-controls, header, footer, button, nav { display: none !important; }
          body, .spec-container { padding: 0 !important; margin: 0 !important; background: #fff !important; font-family: var(--font-family) !important; color: var(--font-color) !important; }
          div { overflow: visible !important; }
          .spec-table-scroll { max-height: none !important; }
          table { width: 100% !important; border-collapse: collapse !important; font-size: 11px !important; }
          .category-label { position: static !important; }
          th, td { border: 1px solid #cbd5e1 !important; padding: 8px 10px !important; word-break: break-word !important; position: static !important; box-shadow: none !important; }
          th { color: var(--header-font-color) !important; background-color: var(--secondary-color) !important; }
          td { color: var(--font-color) !important; }
          .category-row { background-color: #f1f5f9 !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          tbody tr.data-row td:first-child { background-color: transparent !important; }
        }
      `}</style>

      {!lockToTab && (
        <div className="tabs-bar" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '28px', borderBottom: '2px solid #f1f5f9', paddingBottom: '16px', flexWrap: 'wrap', gap: '16px' }}>
          <div style={{ display: 'flex', gap: '8px', overflowX: 'auto' }}>
            {currentTabs.map(tabName => (
              <button
                key={tabName}
                onClick={() => setActiveTab(tabName)}
                style={{ padding: '11px 22px', border: 'none', borderRadius: '8px', cursor: 'pointer', fontWeight: '600', fontSize: '14px', whiteSpace: 'nowrap', fontFamily: 'var(--font-family)', backgroundColor: activeTab === tabName ? 'var(--primary-color)' : '#f1f5f9', color: activeTab === tabName ? '#fff' : '#475569', transition: 'all 0.2s' }}
              >
                {tabName}
              </button>
            ))}
          </div>
          <button onClick={() => navigateTo('/admin')} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: '13px', fontFamily: 'var(--font-family)' }}>
            🔐 Admin Panel
          </button>
        </div>
      )}

      {showFilters && (
        <FilterControls
          activeTab={activeTab}
          filterModes={filterModes}
          filterThroughput={filterThroughput}
          filterOptics={filterOptics}
          filterMag={filterMag}
          setFilterModes={setFilterModes}
          setFilterThroughput={setFilterThroughput}
          setFilterOptics={setFilterOptics}
          setFilterMag={setFilterMag}
          productsToRender={productsToRender}
          isAnyFilterActive={isAnyFilterActive}
          onClearFilters={() => {
            setFilterModes([]);
            setFilterThroughput('all');
            setFilterOptics([]);
            setFilterMag('all');
          }}
          onPrint={handlePrint}
          utm={utmParams[activeTab] || {}}
        />
      )}

      <div
        className="spec-table-scroll"
        style={{ overflow: fixedHeader ? 'auto' : undefined, overflowX: fixedHeader ? undefined : 'auto', maxHeight: fixedHeader ? '80vh' : undefined, border: '1px solid #e2e8f0', borderRadius: '10px' }}
      >
        <table id="spec-matrix-table" style={{ '--spec-head-h': `${headHeight}px`, width: '100%', borderCollapse: 'separate', borderSpacing: 0, textAlign: 'left', fontSize: '14px', lineHeight: '1.5' }}>
          <thead ref={theadRef}>
            <tr style={{ backgroundColor: 'var(--secondary-color)' }}>
              <th style={{ padding: '16px', borderBottom: '2px solid #cbd5e1', color: 'var(--header-font-color)', fontWeight: '700', width: '25%' }}>{featureLabel}</th>
              {productsToRender.map(product => {
                const meta = productMetadata[product];
                const isOptionalFluorescence =
                  activeTab === 'Spectrophotometers / Fluorometers' &&
                  filterModes.includes('Fluorescence') &&
                  meta?.optionalModes?.includes('Fluorescence');
                return (
                  <th key={product} style={{ padding: '16px', borderBottom: '2px solid #cbd5e1', color: 'var(--header-font-color)', fontWeight: '700' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      <span>{product}</span>
                      {isOptionalFluorescence && (
                        <span style={{ fontSize: '10px', background: '#e0f2fe', color: '#0369a1', padding: '2px 6px', borderRadius: '4px', width: 'fit-content', fontWeight: '700', textTransform: 'uppercase' }}>
                          *With Add-on Module
                        </span>
                      )}
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {activeSortedCategories.map(categoryName => {
              const visibleRows = (groupedCategories[categoryName] || [])
                .filter(({ featureName }) => !hiddenItems[featureName]);
              if (visibleRows.length === 0) return null;

              return (
                <React.Fragment key={categoryName}>
                  <tr className="category-row" style={{ backgroundColor: '#f1f5f9' }}>
                    <td
                      colSpan={productsToRender.length + 1}
                      style={{ padding: '14px 16px', fontWeight: '800', color: 'var(--header-font-color)', borderBottom: '1px solid #cbd5e1', textTransform: 'uppercase', fontSize: '12px', letterSpacing: '0.06em' }}
                    >
                      <span className="category-label">{categoryName}</span>
                    </td>
                  </tr>
                  {visibleRows.map(({ featureName, rowData, id }) => (
                    <tr key={`row-${id}`} className="data-row">
                      <td style={{ padding: '14px 16px', fontWeight: '600', color: 'var(--font-color)', verticalAlign: 'top' }}>
                        {featureName}
                      </td>
                      {headers.slice(2).map((productName, colIndex) => {
                        if (!productsToRender.includes(productName)) return null;
                        return (
                          <td key={colIndex} style={{ padding: '14px 16px', color: 'var(--font-color)', verticalAlign: 'top', whiteSpace: 'pre-wrap' }}>
                            {renderCell(rowData[colIndex + 2])}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
