/* DIGITS Offline DB — IndexedDB queue for scans
   Used by scan_qr.html. Also exports to Excel sorted by surname.
   Schema: digits_offline / scans / {id, event_id, session_type, qr_data, studentId, name, section, scan_time, date, timestamp}
*/
(function(){
  const DB = 'digits_offline';
  const STORE = 'scans';
  // VER 3: adds a unique scan_key index so the local queue dedupes exactly like
  // the server's attendance unique index (student+event+session+date).
  const VER = 3;

  // Mirror the server-side unique key: studentId|event_id|session_type|date.
  function scanKey(entry){
    const date = entry.date || (entry.scan_time ? String(entry.scan_time).slice(0,10) : '');
    return [entry.studentId, entry.event_id, entry.session_type, date].join('|');
  }

  function openDB(){
    return new Promise((res, rej)=>{
      const req = indexedDB.open(DB, VER);
      req.onupgradeneeded = e=>{
        const db = e.target.result;
        let s;
        if(!db.objectStoreNames.contains(STORE)){
          s = db.createObjectStore(STORE, {keyPath:'id', autoIncrement:true});
          s.createIndex('event_id','event_id');
          s.createIndex('date','date');
        } else {
          s = e.target.transaction.objectStore(STORE);
        }
        // Backfill-safe: records missing scan_key are simply not indexed; new
        // adds always carry it. ConstraintError is the last-line dedupe.
        if(!s.indexNames.contains('scan_key')){
          s.createIndex('scan_key','scan_key',{unique:true});
        }
      };
      req.onsuccess = ()=> res(req.result);
      req.onerror = ()=> rej(req.error);
    });
  }

  async function addScan(entry){
    const key = scanKey(entry);
    const db = await openDB();
    const existing = await new Promise((res, rej)=>{
      const tx = db.transaction(STORE,'readonly');
      const req = tx.objectStore(STORE).index('scan_key').get(key);
      req.onsuccess = ()=> res(req.result || null);
      req.onerror = ()=> rej(req.error);
    });
    if(existing) return {duplicate:true, id:existing.id, entry:existing};
    return new Promise((res, rej)=>{
      const tx = db.transaction(STORE,'readwrite');
      const req = tx.objectStore(STORE).add(Object.assign({}, entry, {scan_key:key}));
      req.onsuccess = ()=> res({id:req.result});
      // Two concurrent adds for the same key: unique index rejects the second.
      req.onerror = ()=>{
        if(req.error && req.error.name === 'ConstraintError'){
          res({duplicate:true});
        } else {
          rej(req.error);
        }
      };
    });
  }

  async function getAll(){
    const db = await openDB();
    return new Promise((res, rej)=>{
      const tx = db.transaction(STORE,'readonly');
      const req = tx.objectStore(STORE).getAll();
      req.onsuccess = ()=> res(req.result||[]);
      req.onerror = ()=> rej(req.error);
    });
  }

  async function clearAll(){
    const db = await openDB();
    return new Promise((res, rej)=>{
      const tx = db.transaction(STORE,'readwrite');
      const req = tx.objectStore(STORE).clear();
      req.onsuccess = ()=> res(true);
      req.onerror = ()=> rej(req.error);
    });
  }

  async function removeIds(ids){
    const db = await openDB();
    return new Promise((res, rej)=>{
      const tx = db.transaction(STORE,'readwrite');
      const store = tx.objectStore(STORE);
      ids.forEach(id=> store.delete(id));
      tx.oncomplete = ()=> res(true);
      tx.onerror = ()=> rej(tx.error);
    });
  }

  async function count(){
    const all = await getAll();
    return all.length;
  }

  // Extract surname for sorting: "Last, First" -> Last, or "First Last" -> Last
  function surnameOf(name){
    if(!name) return '';
    name = name.trim();
    if(name.includes(',')) return name.split(',')[0].trim().toLowerCase();
    const parts = name.trim().split(/\s+/);
    return parts[parts.length-1].toLowerCase();
  }

  // Build Excel rows: date, timestamp, name, section — sorted by surname
  async function buildRowsForExport(filterEventId){
    let all = await getAll();
    if(filterEventId) all = all.filter(r=>r.event_id===filterEventId);
    // map to sheet rows
    const rows = all.map(r=>{
      // r.scan_time is ISO like 2026-09-02T14:03:22.123
      const d = new Date(r.scan_time);
      const date = isNaN(d) ? (r.date||'') : d.toISOString().slice(0,10);
      const timestamp = isNaN(d) ? (r.timestamp||r.scan_time||'') : d.toLocaleTimeString([], {hour:'2-digit', minute:'2-digit', second:'2-digit'});
      return { Date: date, Timestamp: timestamp, Name: r.name||r.studentId||'', Section: r.section||'', _surname: surnameOf(r.name||'') , _raw: r };
    });
    rows.sort((a,b)=>{
      if(a._surname < b._surname) return -1;
      if(a._surname > b._surname) return 1;
      if(a.Name < b.Name) return -1;
      if(a.Name > b.Name) return 1;
      return 0;
    });
    return rows.map(r=>{
      let eventName = r._raw.event_name || r._raw.event_id;
      if (!r._raw.event_name && r._raw.qr_data) {
        try {
          const q = JSON.parse(r._raw.qr_data);
          if (q && q.eventName) eventName = q.eventName;
        } catch (e) { /* keep fallback */ }
      }
      return {Date:r.Date, Timestamp:r.Timestamp, Name:r.Name, Section:r.Section, Event:eventName, Session:r._raw.session_type};
    });
  }

  async function exportToExcel(filterEventId){
    const rows = await buildRowsForExport(filterEventId);
    if(!rows.length){ alert('No offline scans to export'); return; }
    if(typeof XLSX === 'undefined'){ alert('Excel library not loaded — check internet for SheetJS'); return; }
    const ws = XLSX.utils.json_to_sheet(rows);
    // Style header: set column widths
    ws['!cols'] = [{wch:12},{wch:12},{wch:28},{wch:12},{wch:30},{wch:10}];
    // Add title row? Keep simple header
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Attendance');
    // Add metadata sheet
    const meta = [{Info:'DIGITS Attendance — Offline Export'}, {Generated:new Date().toISOString()}, {Filter: filterEventId||'All events'}, {Count: rows.length}, {Sorted:'Surname A-Z'}];
    const ws2 = XLSX.utils.json_to_sheet(meta);
    ws2['!cols']=[{wch:18},{wch:30}];
    XLSX.utils.book_append_sheet(wb, ws2, 'Meta');
    const fname = `DIGITS_Offline_${filterEventId||'All'}_${new Date().toISOString().slice(0,10)}.xlsx`;
    XLSX.writeFile(wb, fname);
  }

  // Sync queued scans when online — posts to /api/scan-qr/batch if available, else sequential /api/scan-qr
  async function syncQueued(batchedEndpoint){
    const all = await getAll();
    if(!all.length){ return {synced:0, failed:0}; }
    let syncedIds = [];
    let failed = 0;
    // Try batch first
    if(batchedEndpoint){
      try{
        const payload = all.map(r=>({qr_data:r.qr_data, event_id:r.event_id, session_type:r.session_type, scan_time:r.scan_time}));
        const res = await fetch('/api/scan-qr/batch', {method:'POST', headers:{'Content-Type':'application/json'}, credentials:'same-origin', body: JSON.stringify({scans: payload})});
        const j = await res.json();
        if(j.success){
          const indexes = Array.isArray(j.synced_indexes) ? j.synced_indexes : [];
          const dupes = Array.isArray(j.already_scanned_indexes) ? j.already_scanned_indexes : [];
          const toRemove = indexes.concat(dupes);
          if(toRemove.length) await removeIds(toRemove.map(index=>all[index].id));
          return {synced:indexes.length, failed:j.failed||0, batch:true};
        }
      }catch(e){ /* fallback to sequential */ }
    }
    for(const r of all){
      try{
        const res = await fetch('/api/scan-qr', {method:'POST', headers:{'Content-Type':'application/json'}, credentials:'same-origin', body: JSON.stringify({qr_data:r.qr_data, event_id:r.event_id, session_type:r.session_type, scan_time:r.scan_time})});
        const j = await res.json();
        // already_scanned records are dropped from the queue too — they exist
        // server-side already (deduped by attendance_scan_unique), no point retrying.
        if(j.success || j.already_scanned){ syncedIds.push(r.id); }
        else { failed++; }
      }catch(e){ failed++; }
      await new Promise(r=>setTimeout(r,120));
    }
    if(syncedIds.length) await removeIds(syncedIds);
    return {synced: syncedIds.length, failed};
  }

  // expose globally
  window.DigitsOffline = { openDB, addScan, getAll, clearAll, removeIds, count, buildRowsForExport, exportToExcel, syncQueued, surnameOf };
})();
