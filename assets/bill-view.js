// Inline bill view (shared by the homepage and the previous-bill page):
// fetch the bill from PITC through our Cloudflare Worker and render it on
// this page. Works on any page that has #ref-input, #view-bill, #bill-result
// and #ref-error. The number is sent to PITC only to fetch the bill and is
// never stored. If the Worker cannot be reached, the error always offers the
// direct PITC fallback (a form POST to bill.pitc.com.pk, target _blank).
(function(){
  var BILL_API_URL='https://fesco-bill-api.bookspk002.workers.dev';
  var input=document.getElementById('ref-input');
  var err=document.getElementById('ref-error');
  var billBox=document.getElementById('bill-result');
  var viewBtn=document.getElementById('view-bill');
  if(!input||!err||!billBox||!viewBtn){return;}
  // History-only mode: a page (e.g. the previous-bill page) sets
  // data-history-only="true" on its #checker element, and View Bill then
  // shows only the 12-month bill history, not the current bill.
  var historyOnly=false;
  var checkerEl=document.getElementById('checker');
  if(checkerEl&&checkerEl.getAttribute('data-history-only')==='true'){historyOnly=true;}
  var fetching=false;
  // Digit counter (UX only): live count under the input so users can see
  // when they have typed a full 14-digit reference or 10-digit customer ID.
  (function(){
    var c=document.createElement('span');
    c.className='digit-count';c.setAttribute('aria-hidden','true');
    input.parentNode.appendChild(c);
    function upd(){
      var n=normalize(input.value).replace(/[UR]$/,'');
      var d=(n.match(/\d/g)||[]).length;
      if(!d){c.textContent='';c.className='digit-count';return;}
      var target=(d<=10)?10:14;
      c.textContent=d+' / '+target+' digits'+((d===10||d===14)?' \u2713':'');
      c.className='digit-count'+((d===10||d===14)?' ok':'');
    }
    input.addEventListener('input',upd);upd();
  })();
  function normalize(v){return v.replace(/[\s\-]/g,'').toUpperCase();}
  function validate(v){
    var n=normalize(v),suffix='';
    if(/[UR]$/.test(n)){suffix=n.slice(-1);n=n.slice(0,-1);}
    if(/^\d{14}$/.test(n))return{ok:true,type:'Reference No.',num:n,suffix:suffix};
    if(/^\d{13}$/.test(n)&&suffix)return{ok:true,type:'Reference No.',num:n,suffix:suffix};
    if(/^\d{10}$/.test(n))return{ok:true,type:'Customer ID',num:n,suffix:''};
    return{ok:false};
  }
  // Industrial only when this page has an industrial tab and it is active.
  function connKind(){
    var tabI=document.getElementById('conn-industrial');
    if(tabI&&tabI.classList.contains('active'))return 'industrial';
    return 'general';
  }
  // Direct bill open: POST the number straight to the official PITC portal.
  function openPitc(kind,v){
    var num=v.num+(v.suffix?v.suffix:'');
    var param=(v.num.length===10)?'appno':'refno';
    var url='https://bill.pitc.com.pk/fescobill/'+kind+'?'+param+'='+encodeURIComponent(num);
    var f=document.createElement('form');
    f.method='post';f.action=url;f.target='_blank';f.rel='noopener';
    document.body.appendChild(f);f.submit();document.body.removeChild(f);
  }
  function el(tag,txt,cls){
    var n=document.createElement(tag);
    if(txt!=null){n.textContent=txt;}
    if(cls){n.className=cls;}
    return n;
  }
  function money(v){
    if(v==null||v===''){return '—';}
    var s=String(v).trim();
    if(/^\d[\d,]*(\.\d+)?$/.test(s)){return 'Rs '+s;}
    return s;
  }
  function val(v,suffix){
    if(v==null||v===''){return '—';}
    return String(v)+(suffix||'');
  }
  function billRow(tb,label,value,cls){
    var tr=document.createElement('tr');
    if(cls){tr.className=cls;}
    tr.appendChild(el('td',label));
    tr.appendChild(el('td',value));
    tb.appendChild(tr);
  }
  function showBillError(msg){
    billBox.textContent='';
    billBox.classList.add('show');
    var d=el('div',null,'bill-error');
    d.appendChild(el('p',msg));
    var p=el('p','Your bill is still available on the official PITC portal:');
    d.appendChild(p);
    var b=el('button','Open on PITC portal →','btn');
    b.type='button';
    b.addEventListener('click',function(){openPitc(connKind(),validate(input.value));});
    d.appendChild(b);
    billBox.appendChild(d);
  }
  function renderHistory(b){
    if(!b.bill_history||!b.bill_history.length){return false;}
    billBox.appendChild(el('div','Bill History (last 12 months)','bill-sec'));
    var h=el('table',null,'bill-table');
    var head=document.createElement('tr');
    head.className='hist-head';
    head.appendChild(el('th','Month'));head.appendChild(el('th','Units','num'));
    head.appendChild(el('th','Bill (Rs)','num'));head.appendChild(el('th','Paid (Rs)','num'));
    h.appendChild(head);
    b.bill_history.forEach(function(r){
      var tr=document.createElement('tr');
      var mon=r.month||'—';
      if(r.status){mon+=' ('+r.status+')';}
      tr.appendChild(el('td',mon));
      tr.appendChild(el('td',val(r.units),'num'));
      tr.appendChild(el('td',val(r.bill_rs),'num'));
      tr.appendChild(el('td',val(r.payment_rs),'num'));
      h.appendChild(tr);
    });
    billBox.appendChild(h);
    return true;
  }
  function renderBand(b){
    var band=el('div',null,'bill-band');
    band.appendChild(el('div','Payable within due date','band-label'));
    band.appendChild(el('div',money(b.payable_within_due_date),'amt'));
    var due=el('div',null,'due');
    due.appendChild(el('span','Due date: '+val(b.due_date)));
    if(b.bill_month){due.appendChild(el('span','Bill month: '+b.bill_month));}
    band.appendChild(due);
    billBox.appendChild(band);
  }
  // "Pay this bill" helper: payment itself happens in the user's JazzCash,
  // Easypaisa or bank app — never on this site (we are not a licensed
  // payment aggregator). We only show the amount/due date, offer a copy
  // button for the reference number the user typed, and link to the
  // official JazzCash app listing / Easypaisa bill-payments page.
  // The number stays on this page: no storage, no extra network calls.
  function renderPaySection(b){
    var v=validate(input.value);
    var num=v.ok?v.num+(v.suffix?v.suffix:''):'';
    billBox.appendChild(el('div','Pay this bill','bill-sec'));
    billBox.appendChild(el('p','Payable: '+money(b.payable_within_due_date)+'  •  Due date: '+val(b.due_date),'pay-line'));
    // Payment QR: b.qr_payload is PITC's own exact Raast payload, passed
    // through verbatim by the Worker (never constructed here). Rendered with
    // the same qrcode library PITC itself uses. If the payload is absent or
    // the library fails to load, no QR is shown — the copy-number route
    // below always remains.
    if(b.qr_payload){
      var qrWrap=el('div',null,'pay-qr');
      var qrCanvas=document.createElement('canvas');
      qrCanvas.setAttribute('role','img');
      qrCanvas.setAttribute('aria-label','Payment QR code for this bill');
      qrWrap.appendChild(qrCanvas);
      qrWrap.appendChild(el('p','Scan with your bank, JazzCash or Easypaisa app to pay — always confirm the amount and reference number in your app before paying.','checker-note'));
      billBox.appendChild(qrWrap);
      var drawQr=function(m){
        var lib=m.default||m;
        return lib.toCanvas(qrCanvas,b.qr_payload,{errorCorrectionLevel:'M',width:200,margin:2,color:{dark:'#000000',light:'#ffffff'}});
      };
      import('https://cdn.jsdelivr.net/npm/qrcode@1.5.3/+esm').then(drawQr)
      .catch(function(){return import('https://cdn.skypack.dev/qrcode@1.5.3').then(drawQr);})
      .catch(function(){
        qrCanvas.remove();
        qrWrap.insertBefore(el('p','QR code load nahi ho saka — neechay diya gaya reference number copy karke JazzCash, Easypaisa ya bank app se pay karein.','checker-note'),qrWrap.firstChild);
      });
    }
    var row=el('div',null,'pay-ref');
    row.appendChild(el('span',num,'pay-ref-num'));
    var copyBtn=el('button','Copy','btn btn-secondary pay-copy');
    copyBtn.type='button';
    copyBtn.addEventListener('click',function(){
      function done(){copyBtn.textContent='Copied!';setTimeout(function(){copyBtn.textContent='Copy';},2000);}
      if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(num).then(done,function(){fallback();});}
      else{fallback();}
      function fallback(){
        var ta=document.createElement('textarea');ta.value=num;document.body.appendChild(ta);ta.select();
        try{document.execCommand('copy');}catch(e){}
        document.body.removeChild(ta);done();
      }
    });
    row.appendChild(copyBtn);
    billBox.appendChild(row);
    var actions=el('div',null,'result-actions pay-actions');
    var jc=el('a','Pay with JazzCash','btn');
    jc.href='https://play.google.com/store/apps/details?id=com.techlogix.mobilinkcustomer';
    jc.target='_blank';jc.rel='noopener';
    var ep=el('a','Pay with Easypaisa','btn');
    ep.href='https://easypaisa.com.pk/bill-payments/';
    ep.target='_blank';ep.rel='noopener';
    actions.appendChild(jc);
    actions.appendChild(ep);
    billBox.appendChild(actions);
    billBox.appendChild(el('p','1) Copy your reference number above. 2) Open the JazzCash or Easypaisa app. 3) Tap Bill Payment → Electricity → FESCO, paste the number, confirm the amount and pay.','checker-note'));
    var disc=el('p',null,'checker-note');
    disc.appendChild(document.createTextNode('Payment is made in your JazzCash, Easypaisa or bank app — never on this website. We never ask for your card, PIN or password. '));
    var guide=el('a','Full payment guide →');
    guide.href='https://checkfescobill.pk/fesco-bill-payment/';
    disc.appendChild(guide);
    billBox.appendChild(disc);
  }
  function renderBill(b){
    billBox.textContent='';
    billBox.classList.add('show');
    if(historyOnly){
      if(renderHistory(b)){
        billBox.appendChild(el('p','Each month in the history is a full bill — open any month on the official PITC portal to view or print it.','checker-note'));
      }else{
        // Bill found but history unreadable: show the current bill summary
        // plus a PITC route to the history — never a dead end.
        renderBand(b);
        if(b.units){billBox.appendChild(el('p','Units Consumed: '+val(b.units),'checker-note'));}
        billBox.appendChild(el('p','Your current bill was found, but the 12-month history could not be read on this page. Open your bill on the official PITC portal to see the full bill history.','checker-note'));
        var pb=el('button','Open on PITC portal →','btn');
        pb.type='button';
        pb.addEventListener('click',function(){openPitc(connKind(),validate(input.value));});
        billBox.appendChild(pb);
      }
      renderPaySection(b);
      billBox.scrollIntoView({behavior:'smooth',block:'start'});
      return;
    }
    renderBand(b);
    var t=el('table',null,'bill-table');
    var tb=el('tbody');
    t.appendChild(tb);
    billRow(tb,'Reference No.',val(b.reference_no));
    billRow(tb,'Consumer',val(b.name_address));
    billRow(tb,'Consumer ID',val(b.consumer_id));
    billRow(tb,'Sub Division',val(b.division));
    billRow(tb,'Feeder',val(b.feeder));
    var tar=val(b.tariff);
    if(b.tariff_category){tar+=' — '+b.tariff_category;}
    billRow(tb,'Tariff',tar);
    billRow(tb,'Category',val(b.category));
    billRow(tb,'Sanctioned Load',val(b.sanctioned_load_kw,' kW'));
    billRow(tb,'Meter No.',val(b.meter_no));
    billRow(tb,'Previous Reading',val(b.previous_reading));
    billRow(tb,'Present Reading',val(b.present_reading));
    billRow(tb,'Units Consumed',val(b.units),'hl');
    billRow(tb,'Reading Date',val(b.reading_date));
    billRow(tb,'Issue Date',val(b.issue_date));
    billBox.appendChild(t);
    billBox.appendChild(el('div','Charges Breakdown','bill-sec'));
    var c=el('table',null,'bill-table');
    var cb=el('tbody');
    c.appendChild(cb);
    billRow(cb,'Electricity Charges',money(b.total_electricity_charges));
    billRow(cb,'Subsidies',money(b.subsidies));
    billRow(cb,'Net Electricity Charges',money(b.net_electricity_charges));
    billRow(cb,'Taxes',money(b.taxes));
    billRow(cb,'Current Bill',money(b.current_bill));
    billRow(cb,'Arrears',money(b.arrears));
    billRow(cb,'W.E. Credit',money(b.we_credit));
    billRow(cb,'Total FPA',money(b.total_fpa));
    var gt=document.createElement('tr');gt.className='total';
    gt.appendChild(el('td','Grand Total'));gt.appendChild(el('td',money(b.grand_total)));
    cb.appendChild(gt);
    billRow(cb,'Payable After Due Date',money(b.payable_after));
    billBox.appendChild(c);
    if(b.amount_paid!=null){
      billBox.appendChild(el('p','Already paid: '+money(b.amount_paid)+' on '+val(b.payment_date),'checker-note'));
    }
    renderHistory(b);
    renderPaySection(b);
    billBox.appendChild(el('p','To print or download the bill, tap “Open General Bill” above — your bill opens on the official PITC website in a new tab.','checker-note'));
    billBox.scrollIntoView({behavior:'smooth',block:'start'});
  }
  function fetchBillInline(){
    if(fetching){return;}
    var v=validate(input.value);
    if(!v.ok){
      err.textContent='That does not look right. Enter the 14-digit Reference Number from the top-left of your bill (or the 10-digit Customer ID). You can include the U or R shown on your bill.';
      err.classList.add('show');
      input.focus();
      return;
    }
    if(BILL_API_URL.indexOf('YOUR-SUBDOMAIN')!==-1){
      showBillError('Inline bill view is being set up. Please use “Open General Bill” for now — your bill opens directly on the official PITC portal.');
      return;
    }
    fetching=true;
    viewBtn.disabled=true;
    viewBtn.textContent='Fetching…';
    err.classList.remove('show');
    billBox.textContent='';
    billBox.classList.add('show');
    var loadMsg=el('p','Fetching your bill from PITC — please wait… PITC portal kabhi slow hota hai, 1 minute tak lag sakta hai.','bill-loading');
    billBox.appendChild(loadMsg);
    // PITC can be very slow (15-50s+ observed 14 Dec 2026) and the Worker
    // retries once on PITC 5xx/timeout within its own 60s deadline, so the
    // browser must wait longer than that — 30s aborted good fetches.
    var slowTimer=setTimeout(function(){loadMsg.textContent='Abhi bhi koshish jaari hai — PITC slow hai, page band na karein…';},20000);
    var ctrl=new AbortController();
    var timer=setTimeout(function(){ctrl.abort();},75000);
    fetch(BILL_API_URL,{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({number:v.num+(v.suffix?v.suffix:''),mode:(v.num.length===10?'customer-id':connKind())}),
      signal:ctrl.signal
    }).then(function(r){return r.json();}).then(function(data){
      clearTimeout(timer);clearTimeout(slowTimer);
      if(data&&data.ok&&data.bill){renderBill(data.bill);}
      else{showBillError((data&&data.error)||'Bill not found. Please check the number and try again.');}
    }).catch(function(){
      clearTimeout(timer);clearTimeout(slowTimer);
      showBillError('PITC se bill nahi mil saka — PITC portal is waqt slow hai. Dobara View Bill dabayein, ya official PITC portal par kholein.');
    }).finally(function(){
      fetching=false;
      viewBtn.disabled=false;
      viewBtn.textContent='View Bill';
    });
  }
  viewBtn.addEventListener('click',fetchBillInline);
})();
