export interface PdfSection {
  readonly title?: string;
  readonly columns: readonly string[];
  readonly rows: readonly (readonly (string | number | null)[])[];
}

export interface AdminPdfReport {
  readonly filename: string;
  readonly title: string;
  readonly subtitle?: string;
  readonly landscape?: boolean;
  readonly sections: readonly PdfSection[];
}

/** Shared document layout; no browser state or customer data is retained here. */
export async function buildAdminPdf(
  report: AdminPdfReport,
  font: string,
  rtl: boolean,
  pageLabel: string,
) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);
  const doc = new jsPDF({
    orientation: report.landscape ? 'landscape' : 'portrait',
    unit: 'pt',
    format: 'a4',
    putOnlyUsedFonts: true,
  });
  doc.addFileToVFS('Amiri-Regular.ttf', font);
  doc.addFont('Amiri-Regular.ttf', 'Amiri', 'normal');
  doc.setFont('Amiri', 'normal');
  doc.setR2L(false);
  doc.setProperties({ title: report.title, author: 'Tawakkul Modest' });
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  const margin = 36;
  let y = 100;
  const table = (section: PdfSection) => {
    if (y > height - 110) {
      doc.addPage();
      y = 100;
    }
    if (section.title) {
      doc.setFontSize(13);
      doc.setTextColor('#811a3d');
      doc.text(section.title, rtl ? width - margin : margin, y, { align: rtl ? 'right' : 'left' });
      y += 12;
    }
    const columns = [...section.columns];
    const rows = section.rows.map((row) =>
      row.map((value) => (value === null ? '—' : String(value))),
    );
    if (rtl) {
      columns.reverse();
      rows.forEach((row) => row.reverse());
    }
    autoTable(doc, {
      startY: y,
      head: columns.length ? [columns] : [],
      body: rows,
      margin: { top: 100, right: margin, bottom: 42, left: margin },
      styles: {
        // Keep jsPDF's automatic bidi detection; AutoTable's default forces
        // LTR input and corrupts Arabic while explicit global RTL reverses numbers.
        textOptions: {},
        font: 'Amiri',
        fontStyle: 'normal',
        fontSize: 11,
        cellPadding: 6,
        overflow: 'linebreak',
        valign: 'top',
        halign: rtl ? 'right' : 'left',
        lineColor: '#e4e3e7',
        lineWidth: 0.3,
      },
      headStyles: { fontStyle: 'normal', fillColor: '#811a3d', textColor: '#ffffff' },
      alternateRowStyles: { fillColor: '#faf7f8' },
      rowPageBreak: 'avoid',
      showHead: 'everyPage',
      didDrawPage: (data) => {
        y = (data.cursor?.y ?? 100) + 22;
      },
    });
  };
  for (const section of report.sections) table(section);
  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    doc.setR2L(false);
    doc.setFontSize(11);
    doc.setTextColor('#811a3d');
    doc.text('TAWAKKUL MODEST', margin, 28);
    doc.setR2L(false);
    doc.setFontSize(18);
    doc.setTextColor('#141416');
    doc.text(
      doc.splitTextToSize(report.title, width - margin * 2),
      rtl ? width - margin : margin,
      53,
      { align: rtl ? 'right' : 'left', maxWidth: width - margin * 2 },
    );
    if (report.subtitle) {
      doc.setFontSize(10);
      doc.setTextColor('#777583');
      doc.text(report.subtitle, rtl ? width - margin : margin, 78, {
        align: rtl ? 'right' : 'left',
        maxWidth: width - margin * 2,
      });
    }
    doc.setDrawColor('#e4e3e7');
    doc.line(margin, height - 32, width - margin, height - 32);
    doc.setFontSize(10);
    doc.setTextColor('#777583');
    doc.text(pageLabel + ' ' + page + ' / ' + pages, width / 2, height - 18, { align: 'center' });
  }
  return doc;
}
