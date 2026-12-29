/* JSK bill layout, shared by the warehouse (Send with PDF) and the bill page (Download PDF).
   Classic script: window.jskBillPdf(JsPDF, bill, logoDataUrl) returns a jsPDF document.
   bill = { no, date, client:{name,address}, lines:[{name,variant,qty,unit,rate,amount,thumb}], subtotal, delivery, discount, total } */
(function () {
  var INK = [36, 28, 31], MUTED = [107, 94, 83], TEAL = [15, 110, 110], MAROON = [108, 30, 60];
  var RULE = [228, 212, 172], ROWLINE = [241, 234, 218], PALE = [243, 223, 169], PALE_TEXT = [133, 89, 26];
  var L = 65, R = 530, ROW = 35, BOTTOM = 700;

  function money(n) { return 'Rs. ' + Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 }); }
  function okImg(s) { return typeof s === 'string' && /^data:image\/(jpeg|png);/.test(s); }
  function imgType(s) { return /^data:image\/png/.test(s) ? 'PNG' : 'JPEG'; }

  function jskBillPdf(JsPDF, bill, logo) {
    var doc = new JsPDF({ unit: 'pt', format: 'a4' });
    var y = 0;
    function color(c) { doc.setTextColor(c[0], c[1], c[2]); }
    function fill(c) { doc.setFillColor(c[0], c[1], c[2]); }
    function stroke(c) { doc.setDrawColor(c[0], c[1], c[2]); }
    function put(t, x, yy, o) { doc.text(String(t), x, yy, o); }

    function tableHead() {
      doc.setFont('courier', 'bold'); doc.setFontSize(7.5); color(INK);
      put('S.NO', 83, y, { align: 'center' });
      put('ITEM', 106, y);
      put('QUANTITY', 355, y, { align: 'right' });
      color(TEAL);
      put('PRICE', 445, y, { align: 'right' });
      put('AMOUNT', R, y, { align: 'right' });
      y += 10; stroke(INK); doc.setLineWidth(0.6); doc.line(L, y, R, y); doc.setLineWidth(0.2);
    }

    function header() {
      if (logo) doc.addImage(logo, imgType(logo), 67, 70, 26, 26);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); color(MUTED);
      put('Invoice No.', R, 78, { align: 'right' });
      doc.setFont('courier', 'bold'); doc.setFontSize(10); color(INK);
      put(bill.no, R, 92, { align: 'right' });
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); color(MUTED);
      put('Date: ' + bill.date, R, 105, { align: 'right' });
      stroke(RULE); doc.setLineDashPattern([1.2, 3], 0); doc.setLineWidth(1.2);
      doc.line(L, 118, R, 118);
      doc.setLineDashPattern([], 0); doc.setLineWidth(0.2);
      doc.setFont('times', 'bold'); doc.setFontSize(18); color(INK);
      put(bill.client.name || 'Customer', L, 150);
      if (bill.client.address) {
        doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); color(MUTED);
        doc.splitTextToSize(bill.client.address, 300).slice(0, 2).forEach(function (t, i) { put(t, L, 164 + i * 11); });
      }
      y = 196;
      tableHead();
    }

    function pill(x, yc, label) {
      doc.setFont('helvetica', 'bold'); doc.setFontSize(7);
      var w = doc.getTextWidth(label) + 12;
      fill(PALE); doc.roundedRect(x, yc - 6, w, 12, 6, 6, 'F');
      color(PALE_TEXT); put(label, x + 6, yc + 2.4);
      return w;
    }

    header();
    bill.lines.forEach(function (ln, i) {
      if (y + ROW > BOTTOM) { doc.addPage(); y = 60; tableHead(); }
      var yc = y + 19;
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); color(INK);
      put(i + 1, 83, yc + 3, { align: 'center' });
      if (okImg(ln.thumb)) doc.addImage(ln.thumb, imgType(ln.thumb), 106, yc - 10, 20, 20);
      else { stroke(RULE); fill([241, 230, 201]); doc.roundedRect(106, yc - 10, 20, 20, 4, 4, 'FD'); }
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9); color(INK);
      var name = String(ln.name || '').slice(0, 38);
      put(name, 134, yc + 3);
      var variant = String(ln.variant || '').replace(/ · /g, ' + ');
      if (variant && variant !== 'Standard') pill(134 + doc.getTextWidth(name) + 6, yc, variant.slice(0, 30));
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9); color(INK);
      put(ln.qty + ' ' + (ln.unit || 'pc'), 355, yc + 3, { align: 'right' });
      doc.setFont('courier', 'normal'); color(TEAL);
      put(money(ln.rate), 445, yc + 3, { align: 'right' });
      put(money(ln.amount), R, yc + 3, { align: 'right' });
      stroke(ROWLINE); doc.line(L, y + ROW, R, y + ROW);
      y += ROW;
    });

    if (y > 640) { doc.addPage(); y = 60; }
    y += 14; stroke(INK); doc.setLineWidth(0.8); doc.line(L, y, R, y); doc.setLineWidth(0.2);
    y += 20;
    function sumRow(label, value) {
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9); color(MUTED);
      put(label, 459, y, { align: 'right' });
      doc.setFont('courier', 'normal'); color(INK);
      put(value, R, y, { align: 'right' });
      y += 17;
    }
    sumRow('Items Subtotal', money(bill.subtotal));
    if (Number(bill.discount) > 0) sumRow('Discount', '- ' + money(bill.discount));
    if (Number(bill.delivery) > 0) sumRow('Delivery Charges', money(bill.delivery));
    y += 4;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); color(MUTED);
    put('Total Price', 430, y + 4, { align: 'right' });
    doc.setFont('times', 'bold'); doc.setFontSize(16); color(MAROON);
    put(money(bill.total), R, y + 4, { align: 'right' });
    y += 30;

    var fy = Math.max(y + 30, 600);
    stroke(RULE); doc.line(L, fy, R, fy);
    doc.setFont('times', 'bold'); doc.setFontSize(9); color(INK);
    put('JSK CREATION', 297 - 8, fy + 18, { align: 'right' });
    put('Beads & Jewellery Supply', 297 + 8, fy + 18);
    doc.setProperties({ title: bill.no });
    return doc;
  }

  window.jskBillPdf = jskBillPdf;
})();
