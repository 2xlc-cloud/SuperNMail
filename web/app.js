"use strict";
const $ = s => document.querySelector(s);
const main = $("main"), rows = $("#rows"), reader = $("#reader");
let profiles = [], accounts = [], account = "", folder = "", query = "", offset = 0;
let live = false, box = {}, reference = "", busy = false;
let treeId = 0, listId = 0, mailId = 0;
const mobile = matchMedia("(max-width:740px)");
const paths = {
  person:"M12 12a5 5 0 1 0 0-10 5 5 0 1 0 0 10M2 22v-3c0-7 20-7 20 0v3Z",
  folder:"M2 5h8l2 2h10v13H2Z", inbox:"M2 15l3-11h14l3 11v5H2Zm0 0h6l1 2h6l1-2h6",
  sent:"M2 3l20 9-20 9 3-9Zm3 9h17", drafts:"M4 3h16v18H4Zm4 5h8M8 12h8M8 16h4",
  trash:"M3 6h18M6 6l1 15h10l1-15M10 3h4", archive:"M3 4h18v5H3Zm2 5v11h14V9M10 13h4",
  junk:"M12 3 2 21h20ZM12 10v4m0 3v.1", menu:"M3 5h18M3 12h18M3 19h18",
  search:"M10 17a7 7 0 1 0 0-14 7 7 0 1 0 0 14m5-2 6 6",
  refresh:"M20 5v6h-6m6 0a8 8 0 1 0-1 6", filter:"M2 5h20M6 12h12m-8 7h4",
  full:"M3 8V3h5m8 0h5v5m0 8v5h-5m-8 0H3v-5",
  settings:"M3 6h4m4 0h10M3 18h10m4 0h4M7 3v6h4V3Zm6 12v6h4v-6Z",
  power:"M12 2v10M7 5a9 9 0 1 0 10 0", edit:"M3 21l5-1L21 7l-4-4L4 16ZM14 6l4 4",
  clip:"M21 11l-9 9a6 6 0 0 1-8-8l9-9a4 4 0 0 1 6 6l-9 9a2 2 0 0 1-3-3l8-8",
  minimize:"M5 19h14", close:"M5 5l14 14M19 5 5 19",
  select:"M4 4h16v16H4Zm4 8 3 3 5-6",
  readall:"M2 12l5 5L18 6M12 16l1 1L23 7",
  broom:"M19 3l-7 9M8 11l8 6-4 5-9-5Zm-1 7 2-3m2 5 2-3"
};
function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg","svg");
  const path = document.createElementNS(svg.namespaceURI,"path");
  svg.setAttribute("viewBox","0 0 24 24");
  svg.setAttribute("aria-hidden","true");
  path.setAttribute("d",paths[name] || paths.folder);
  if (["person","folder"].includes(name)) path.setAttribute("fill","currentColor");
  svg.append(path);
  return svg;
}
document.querySelectorAll("[data-icon]").forEach(n => {
  n.prepend(icon(n.dataset.icon));
  if (n.title) n.setAttribute("aria-label",n.title);
});
function calendar() {
  const now = new Date();
  $("#today").textContent = ["weekday","month"].map(k => now.toLocaleString("de-DE",{[k]:"long"})).join("\n") + "\n" + now.getFullYear();
  $("#day").textContent = now.getDate();
}
calendar();
setInterval(calendar,60000);
function element(tag,text,cls="") {
  const n = document.createElement(tag);
  n.className = cls;
  n.textContent = text;
  return n;
}
function button(label,action,cls) {
  const n = element("button",label,cls);
  n.onclick = action;
  return n;
}
async function request(path,params={},binary=false) {
  const post = ["/action","/login","/logout","/alive"].includes(path) || path === "/prefs" && Object.keys(params).length > 0;
  const headers = {};
  if (post) headers["Content-Type"] = "application/json";
  const response = await fetch(post ? path : path + "?" + new URLSearchParams(params), {
    headers, method:post ? "POST":"GET", body:post ? JSON.stringify(params):undefined
  }).catch(() => { throw Error("Verbindung unterbrochen. Vor erneutem Versand Postfach prüfen."); });
  if (response.status === 401) {
    const text = await response.text();
    showLogin(text);
    throw Error(text || "Bitte anmelden.");
  }
  if (response.status === 403) throw Error("Postfach nicht mehr freigegeben. Bitte aktualisieren.");
  if (!response.ok) throw Error(response.status === 422 ? await response.text() :
    response.status === 404 ? "Nachricht nicht mehr vorhanden." :
    response.status === 400 ? "Eingaben prüfen oder Suchanfrage kürzen." :
    response.status === 413 ? "Anhänge zu groß." : "Anfrage fehlgeschlagen. Verbindung und Postfach prüfen.");
  return binary ? response.blob() : response.json();
}
const locationArgs = () => ({live:Number(live),account,folder});
const folderName = name => ({INBOX:"Posteingang",Drafts:"Entwürfe",Sent:"Gesendet",Trash:"Papierkorb",Junk:"Spam",Archive:"Archiv"})[name] || name;
const count = n => n == null ? "" : n.toLocaleString("de-DE");
function choices() {
  const selector = $("#accounts");
  selector.replaceChildren();
  for (const a of profiles) if (a.sender) selector.add(new Option("Live · " + a.name,"live:"+a.key));
  selector.add(new Option("Archiv · Alle Konten",""));
  for (const a of profiles) selector.add(new Option("Archiv · " + a.name,a.key));
  selector.value = live ? "live:"+account : account;
  $("#compose").hidden = !profiles.some(a=>a.sender);
}
// The picture stays in this browser, one per address.
let avatarOwner = "";
function showAvatar(owner) {
  avatarOwner = owner;
  const saved = preference("avatar."+owner);
  const picture = $("#avatar img");
  if (saved) picture.src = saved; else picture.removeAttribute("src");
  picture.hidden = !saved;
  $("#avatarReset").hidden = !saved;
  $("#avatarAddress").textContent = owner;
  $("#avatar svg").style.display = saved ? "none" : "";
}
async function changeAvatar(file,owner) {
  try {
    if (!["image/png","image/jpeg"].includes(file.type)) throw Error();
    const image = await createImageBitmap(file);
    const side = Math.min(image.width,image.height);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 256;
    // Centre crop to a square; small enough for the browser's storage.
    canvas.getContext("2d").drawImage(image,(image.width-side)/2,(image.height-side)/2,side,side,0,0,256,256);
    image.close();
    remember("avatar."+owner,canvas.toDataURL("image/png"));
    showAvatar(avatarOwner);
  } catch { toast("Bild nicht übernommen. Bitte eine PNG- oder JPG-Datei wählen."); }
}
$("#avatar").onclick = $("#avatarChoose").onclick = ()=>{ $("#avatarFile").dataset.owner = avatarOwner; $("#avatarFile").click(); };
$("#avatarFile").onchange = e=>{
  const [file] = e.target.files;
  if (file) changeAvatar(file,e.target.dataset.owner);
  e.target.value = "";
};
$("#avatarReset").onclick = ()=>{
  remember("avatar."+avatarOwner,"");
  showAvatar(avatarOwner);
};
// The server list is ordered by role; put every folder below its real parent.
function folderTree(folders) {
  const root = {children:new Map()};
  folders.forEach((entry,index) => {
    const [name,sep,role] = entry;
    const parts = sep ? name.split(sep).filter(Boolean) : [name];
    let node = root;
    parts.forEach((part,depth) => {
      const key = !depth && part.toUpperCase() === "INBOX" ? "INBOX" : part;
      if (!node.children.has(key)) node.children.set(key,{part:key,children:new Map(),rank:Infinity});
      node = node.children.get(key);
    });
    node.entry = entry;
    if (role) node.rank = index;
  });
  return root;
}
function walkFolders(node,visit,depth=0) {
  const children = [...node.children.values()].sort((a,b)=>
    a.rank === b.rank ? a.part.localeCompare(b.part,"de") : a.rank - b.rank);
  for (const child of children) {
    // Keep the server's name where the translation would repeat a neighbour.
    const label = folderName(child.part);
    const repeated = children.filter(c=>folderName(c.part) === label).length > 1;
    visit(child,repeated ? child.part : label,depth);
    walkFolders(child,visit,depth+1);
  }
}
function navigation() {
  const nav = $("nav");
  nav.replaceChildren();
  choices();
  const current = live ? box : accounts.find(a => a.key === account);
  $("#name").textContent = current ? current.name.split("@")[0] : "SuperNMail";
  $("#address").textContent = current?.name || "Alle Konten";
  showAvatar(current?.name || "");
  const sum = a => a.folders.reduce((s,f) => s + (f[3] || 0),0);
  $("#summary").textContent = live ? "Live · IMAP / SMTP" : count(current ? sum(current) : accounts.reduce((s,a) => s + sum(a),0)) + " archiviert";
  if (live && box.quota) {
    const [used,max] = box.quota;
    const meter = element("progress","");
    meter.max = max; meter.value = used;
    $("#summary").replaceChildren(meter,element("span",Math.round(100*used/max)+" % von "+size(max*1024)+" verwendet"));
  }
  function add(name,label,role,n,key=account,depth=0) {
    const active = name === folder && key === account;
    const item = button("",() => {
      account = key; folder = name;
      navigation(); loadList();
    },active ? "active":"");
    item.title = name || label;
    if (depth) item.style.paddingLeft = (12+22*depth)+"px";
    item.append(icon(role),element("span",label,"cut"),element("small",count(n)));
    const total = live && role === "trash" ? box.folders.find(f=>f[0]===name)?.[3] : 0;
    if (total) {
      const line = element("div","","navLine"), clear = button("✕",()=>emptyLater({...locationArgs(),folder:name},label));
      clear.title = "Papierkorb endgültig leeren ("+count(total)+")";
      line.append(item,clear);
      nav.append(line);
    } else nav.append(item);
    if (active) $("#scope").textContent = label;
  }
  const unread = live && box.folders?.find(f=>f[0]==="INBOX")?.[4];
  document.title = (unread ? "("+unread+") " : "")+"SuperNMail";
  if (!live) add("","Alle Nachrichten","archive",null);
  if (!current) {
    for (const a of accounts) add("",a.name,"person",sum(a),a.key);
  } else {
    walkFolders(folderTree(current.folders),(node,label,depth) => {
      if (!node.entry) {
        // A parent that holds no messages itself, or is not archived.
        const group = element("div","","folderGroup");
        if (depth) group.style.paddingLeft = (12+22*depth)+"px";
        group.append(icon("folder"),element("span",label,"cut"));
        nav.append(group);
        return;
      }
      const [name,,role,n,unread] = node.entry;
      add(name,label,role,live ? unread || "" : n,account,depth);
    });
  }
  if (live && box.folders) {
    const tools = element("div","","folderTools");
    tools.append(button("＋ Neuer Ordner",()=>folderForm(false)),button("⌫ Aufräumen",()=>$("#cleanupOpen").click()));
    const chosen = box.folders.find(f=>f[0]===folder);
    if (chosen && !chosen[2] && folder !== "INBOX") tools.append(button("✎ Umbenennen",()=>folderForm(true)));
    nav.append(tools);
  }
}
function folderForm(rename) {
  const dialog = $("#folderDialog"), parent = $("#folderParent"), name = $("#folderNewName");
  const delimiter = box.folders.find(f=>f[0]===folder)?.[1];
  dialog.dataset.rename = rename ? folder : "";
  dialog.dataset.account = account;
  $("#folderTitle").textContent = rename ? "Ordner umbenennen" : "Neuer Ordner";
  $("#folderParentLabel").hidden = rename;
  parent.replaceChildren(new Option("(oberste Ebene)",""));
  for (const [path,separator] of box.folders) if (separator) parent.add(new Option(folderName(path),path));
  name.value = rename ? (delimiter ? folder.split(delimiter).pop() : folder) : "";
  $("#folderError").textContent = "";
  dialog.showModal();
  name.select();
}
$("#folderCancel").onclick = ()=>$("#folderDialog").close();
$("#folderForm").onsubmit = async e=>{
  e.preventDefault();
  const dialog = $("#folderDialog"), old = dialog.dataset.rename, owner = dialog.dataset.account;
  const data = {account:owner,name:$("#folderNewName").value};
  if (old) Object.assign(data,{action:"renamefolder",folder:old});
  else Object.assign(data,{action:"mkfolder",parent:$("#folderParent").value});
  $("#folderSave").disabled = true;
  try {
    const result = await request("/action",data);
    dialog.close();
    if (live && account === owner) { if (result.renamed) folder = result.renamed[1]; refresh(); }
  } catch (error) { $("#folderError").textContent = error.message; }
  finally { $("#folderSave").disabled = false; }
};
function resetFilters() {
  for (const n of document.querySelectorAll("#filters input")) {
    if (n.type === "date") n.value = ""; else n.checked = false;
  }
}
function switchMode(value) {
  live = value.startsWith("live:");
  account = live ? value.slice(5) : value;
  folder = live ? "INBOX" : "";
  $("#sort").value = "date";
  $("#filters").hidden = $("#search").hidden = true;
  query = $("#query").value = "";
  resetFilters(); refresh();
}
async function refresh() {
  closeMailDialog();
  const id = ++treeId;
  ++mailId; ++listId;
  main.classList.toggle("live",live);
  main.classList.remove("reading","folders");
  reader.replaceChildren(); rows.textContent = "Postfach wird geladen …";
  $("nav").replaceChildren();
  $("#scope").textContent = live ? "Live-Postfach":"Archiv";
  $("#total").textContent = $("#range").textContent = "";
  $("#prev").disabled = $("#next").disabled = true;
  try {
    const available = await request("/profile");
    if (id !== treeId) return;
    profiles = available;
    if (!profiles.length) throw Error("Keine Postfächer freigegeben.");
    if (account && !profiles.some(a=>a.key===account && (!live || a.sender))) return switchMode("");
    choices();
    const data = await request("/tree",{live:Number(live),account});
    if (id !== treeId) return;
    if (live) {
      box = data;
      if (!box.folders.some(f => f[0] === folder)) folder = box.folders[0]?.[0] || "INBOX";
    } else {
      accounts = data;
      if (!accounts.some(a => a.key === account && (!folder || a.folders.some(f => f[0] === folder)))) account = folder = "";
    }
    for (const opt of $("#sort").options) opt.disabled = live && !box.sortable && opt.index > 1;
    $("#sort").options[0].text = live && !box.sortable ? "Eingang ↓":"Datum ↓";
    $("#sort").options[1].text = live && !box.sortable ? "Eingang ↑":"Datum ↑";
    navigation(); loadList();
  } catch (e) {
    if (id === treeId) {
      rows.replaceChildren(element("p",e.message,"empty"));
      if (live) rows.append(button("Zum Archiv",() => switchMode("")));
    }
  }
}
function date(seconds,full=false) {
  if (!seconds) return "";
  const d = new Date(seconds*1000);
  return d.toLocaleString("de-DE",full ? {dateStyle:"long",timeStyle:"short"} :
    d.toDateString() === new Date().toDateString() ? {timeStyle:"short"} : {dateStyle:"short"});
}
function size(bytes) {
  return bytes >= 1048576 ? (bytes/1048576).toFixed(1)+" MiB" : Math.ceil(bytes/1024)+" KiB";
}
function filters() {
  const options = {};
  for (const n of document.querySelectorAll("#filters input")) {
    if (n.type === "date" && n.value) {
      const d = new Date(n.value+"T00:00:00");
      if (n.id === "until") d.setDate(d.getDate()+1);
      options[n.id] = d.getTime()/1000;
    } else if (n.checked) options[n.id] = 1;
  }
  $("#filter").classList.toggle("marked",!!Object.keys(options).length);
  return options;
}
const rowTitle = m => (m.flagged ? "★ ":"");
function mailRow(m,role) {
  rememberContacts(m.sender,m.recipient);
  const row = button("",event => {
    const check = event.target.closest(".check");
    // On the phone every tap selects while multiple selection is on.
    if (live && (check || event.ctrlKey || event.metaKey || event.shiftKey || multi && mobile.matches)) {
      setMulti(true); select(row,event.shiftKey);
    } else if (event.detail < 2) openMail(m,row);
  },"row");
  row.dataset.key = m.key;
  row.mail = m;
  row.ondblclick = event => { if (!selected.size && !event.target.closest(".check")) maximizeMail(); };
  row.title = "Doppelklick zum maximierten Öffnen";
  row.classList.toggle("unread",!!m.unread);
  const detail = element("span","","details");
  const from = live && ["sent","drafts"].includes(role) ? m.recipient : m.sender;
  const top = element("span","","line"), bottom = element("span","","line");
  if (m.spam) {
    const mark = element("span","⚠","spamMark");
    mark.title = m.spam;
    mark.setAttribute("aria-label",m.spam);
    top.append(mark);
  }
  top.append(element("span",rowTitle(m) + (from || "Unbekannt").replace(/\s*<[^>]+>$/,"").replace(/^"|"$/g,"") || from,"cut"),element("time",date(m.sent)));
  bottom.append(element("span",(m.has_attachments ? "📎 ":"") + (m.subject || "(Ohne Betreff)"),"cut"),element("small",size(m.size)));
  detail.append(top,bottom);
  if (live) {
    const check = element("span","","check");
    check.title = "Auswählen (Umschalt für einen Bereich)";
    row.append(check);
  }
  row.append(detail);
  return row;
}
function showCounts(data) {
  const n = data.rows.length;
  listTotal = data.total;
  $("#total").textContent = count(data.total) + (data.total === 1 ? " Nachricht":" Nachrichten");
  $("#range").textContent = n ? (offset+1)+" – "+(offset+n):"";
  $("#next").disabled = !data.more;
  const role = live && box.folders?.find(f=>f[0]===folder)?.[2];
  $("#emptyBar").hidden = !["trash","junk"].includes(role) || !data.total || !!emptying;
  $("#empty").textContent = role === "junk" ? "Spam leeren" : "Papierkorb leeren";
}
// Deleting is final: it starts after a moment, in which it can be taken back.
let emptying = null, listTotal = 0, whole = false;
function emptyLater(where,label,forever=false) {
  if (emptying) return toast("Bitte warten, bis der vorige Vorgang ausgeführt ist.");
  $("#emptyBar").hidden = true;
  const run = async ()=>{
    try {
      const result = await request("/action",{...where,action:"empty",forever});
      toast((result.deleted === 1 ? "1 Nachricht":count(result.deleted)+" Nachrichten")+" endgültig gelöscht.");
    } catch (e) { toast(e.message); }
    emptying = null;
    if (live && account === where.account) refresh();
  };
  emptying = setTimeout(run,8000);
  toast("„"+label+"“ wird in 8 Sekunden endgültig geleert.","Rückgängig",()=>{
    clearTimeout(emptying); emptying = null; if (live) loadList(offset);
  });
}
$("#empty").onclick = ()=>emptyLater(locationArgs(),folderName(folder));
const listArgs = () => ({...locationArgs(),...filters(),offset,q:query,sort:$("#sort").value});
// New mail appears by itself. Rows that stay keep their element, so selection,
// the open message and the scroll position are not disturbed.
let shownList = 0, edits = 0, polling = false;
function mergeList(data) {
  const role = box.folders?.find(f=>f[0]===folder)?.[2];
  const known = new Map([...rows.querySelectorAll(".row")].map(row=>[row.dataset.key,row]));
  const keys = new Set(data.rows.map(m=>m.key));
  for (const node of [...rows.children]) if (!keys.has(node.dataset.key)) node.remove();
  data.rows.forEach((m,i) => {
    let row = known.get(m.key);
    if (row) {
      const flagged = !!row.mail.flagged;
      Object.assign(row.mail,m);
      row.classList.toggle("unread",!!m.unread);
      const name = row.querySelector(".cut");
      if (flagged !== !!m.flagged) name.textContent = rowTitle(m)+name.textContent.replace(/^★ /,"");
    } else row = mailRow(m,role);
    if (rows.children[i] !== row) rows.insertBefore(row,rows.children[i] || null);
  });
  if (!data.rows.length) rows.append(element("p","Keine Nachrichten gefunden","empty"));
  for (const key of selected) if (!keys.has(key)) selected.delete(key);
  showCounts(data);
}
async function poll() {
  if (polling || changing || main.hidden || !shownList || shownList !== listId) return;
  // In the background only the folder counts matter, for the number in the tab title.
  if (document.hidden && !live) return;
  polling = true;
  const tree = treeId, list = listId, before = edits;
  const stale = () => tree !== treeId || list !== listId || before !== edits || changing;
  try {
    if (!document.hidden) {
      const data = await request("/list",listArgs());
      if (stale()) return;
      const shown = [...rows.querySelectorAll(".row")].map(row=>row.dataset.key).join();
      mergeList(data);
      // Rebuilding the selection bar would close an open "move to" menu.
      if (shown !== data.rows.map(m=>m.key).join()) updateSelection();
    }
    const folders = await request("/tree",{live:Number(live),account});
    if (stale()) return;
    if (JSON.stringify(folders) !== JSON.stringify(live ? box : accounts)) {
      if (live) box = folders; else accounts = folders;
      navigation();
    }
  } catch (e) {} // The next run tries again; the list on screen stays usable.
  finally { polling = false; }
}
setInterval(poll,30000);
document.addEventListener("visibilitychange",poll);
async function loadList(start=0) {
  closeMailDialog();
  const id = ++listId;
  ++mailId;
  main.classList.remove("folders","reading");
  offset = start;
  $("#prev").disabled = $("#next").disabled = true;
  $("#range").textContent = $("#total").textContent = "";
  reader.replaceChildren();
  selected.clear(); anchor = null; whole = false; updateSelection();
  $("#emptyBar").hidden = true;
  rows.replaceChildren(element("p","Laden …","empty"));
  try {
    const data = await request("/list",listArgs());
    if (id !== listId) return;
    rows.replaceChildren();
    shownList = id;
    const role = box.folders?.find(f=>f[0]===folder)?.[2];
    for (const m of data.rows) rows.append(mailRow(m,role));
    const n = data.rows.length;
    if (!n) rows.append(element("p","Keine Nachrichten gefunden","empty"));
    showCounts(data);
    if (n && !mobile.matches && $("#auto").checked && !live) rows.firstChild.click();
  } catch (e) {
    if (id === listId) rows.replaceChildren(element("p",e.message,"empty"));
  } finally { if (id === listId) $("#prev").disabled = !offset; }
}

const selected = new Set();
let anchor = null;
// Several folders can have the trash role; the one highest in the tree is the account's own.
function trashFolder() {
  const depth = f => f[1] ? f[0].split(f[1]).length : 1;
  return box.folders?.filter(f=>f[2]==="trash").sort((a,b)=>depth(a)-depth(b))[0]?.[0];
}
// The server learns from mail moved into or out of the spam folder (Mailcow does so by default).
function spamAction() {
  const role = box.folders?.find(f=>f[0]===folder)?.[2];
  if (!box.movable || ["sent","drafts","trash"].includes(role)) return null;
  if (role === "junk") return {label:"Kein Spam",target:"INBOX"};
  const depth = f => f[1] ? f[0].split(f[1]).length : 1;
  const junk = box.folders.filter(f=>f[2]==="junk").sort((a,b)=>depth(a)-depth(b))[0]?.[0];
  return junk ? {label:"Als Spam",target:junk} : null;
}
function updateSelection() {
  const list = [...rows.querySelectorAll(".row")];
  for (const row of list) {
    const on = whole || selected.has(row.dataset.key);
    row.classList.toggle("selected",on);
    row.setAttribute("aria-selected",String(on));
  }
  $("#selection").hidden = !selected.size;
  if (!selected.size) { whole = false; return; }
  $("#selCount").textContent = whole ? "Alle "+count(listTotal)+" im Ordner" : selected.size+" ausgewählt";
  // Only for the plain folder: with a search or filter "all" would be ambiguous.
  $("#selFolder").hidden = whole || !!query || !!Object.keys(filters()).length || listTotal <= selected.size;
  $("#selFolder").textContent = "Alle "+count(listTotal)+" im Ordner";
  const move = $("#selMove"), trash = trashFolder();
  move.replaceChildren(new Option("Verschieben …",""));
  for (const [name] of box.folders) if (name !== folder) move.add(new Option(folderName(name),name));
  move.hidden = !box.movable;
  $("#selTrash").hidden = !box.movable || !trash || trash === folder;
  // Suggested for large amounts, which would only fill the trash. There the folder has its own button.
  $("#selForever").hidden = !whole || listTotal <= 1000 || trash === folder;
  const spam = spamAction();
  $("#selSpam").hidden = !spam;
  $("#selSpam").textContent = spam?.label || "";
}
function select(row,range) {
  whole = false;
  const list = [...rows.querySelectorAll(".row")];
  const from = list.findIndex(r=>r.dataset.key === anchor), to = list.indexOf(row);
  if (range && from >= 0) {
    for (const r of list.slice(Math.min(from,to),Math.max(from,to)+1)) selected.add(r.dataset.key);
  } else {
    const key = row.dataset.key;
    if (!selected.delete(key)) selected.add(key);
    anchor = key;
  }
  updateSelection();
}
// Off by default; the browser remembers the choice.
let multi = false;
function setMulti(value) {
  multi = value;
  main.classList.toggle("multi",multi);
  $("#selectMode").classList.toggle("marked",multi);
  $("#selectMode").setAttribute("aria-pressed",String(multi));
  if (!multi) clearSelection();
  remember("multi",multi);
}
$("#selectMode").onclick = ()=>setMulti(!multi);
// The whole folder, whatever the list currently shows.
$("#readAll").onclick = async ()=>{
  if (!live || changing) return;
  const where = locationArgs();
  changing = true;
  try {
    const result = await request("/action",{...where,all:true,action:"seen",value:true});
    toast(!result.count ? "Keine ungelesenen Nachrichten in „"+folderName(where.folder)+"“." :
      (result.count === 1 ? "1 Nachricht" : count(result.count)+" Nachrichten")+" als gelesen markiert.");
    if (result.count && where.account === account && where.folder === folder) refresh();
  } catch (e) { toast(e.message); }
  finally { changing = false; }
};
function selectAll() {
  setMulti(true);
  for (const row of rows.querySelectorAll(".row")) selected.add(row.dataset.key);
  updateSelection();
}
function clearSelection() { selected.clear(); anchor = null; whole = false; updateSelection(); }
$("#selFolder").onclick = ()=>{ selectAll(); whole = true; updateSelection(); };
let changing = false;
async function changeSelected(action,value,target) {
  if (changing || !selected.size) return;
  const where = locationArgs(), trash = trashFolder();
  const request_ = whole ? {...where,all:true,action,value,target} : {...where,keys:[...selected],action,value,target};
  const run = async ()=>{
    changing = true;
    try {
      const result = await request("/action",request_);
      if (action === "move") {
        const number = result.count === 1 ? "1 Nachricht" : count(result.count)+" Nachrichten";
        toast(number+(target === trash ? " in den Papierkorb" : " nach "+folderName(target))+" verschoben.");
      }
      if (where.account === account && where.folder === folder) refresh();
    } catch (e) { toast(e.message); }
    finally { changing = false; emptying = null; }
  };
  if (!whole || action !== "move") return run();
  // A whole folder is tedious to bring back: start after a moment, in which it can be taken back.
  if (emptying) return;
  const what = "Alle "+count(listTotal)+" Nachrichten aus „"+folderName(folder)+"“";
  clearSelection();
  emptying = setTimeout(run,8000);
  toast(what+(target === trash ? " kommen" : " werden")+" in 8 Sekunden "+
    (target === trash ? "in den Papierkorb." : "nach "+folderName(target)+" verschoben."),
    "Rückgängig",()=>{ clearTimeout(emptying); emptying = null; });
}
const trashSelected = () => { if (!$("#selTrash").hidden) changeSelected("move",true,trashFolder()); };
$("#selClear").onclick = clearSelection;
$("#selForever").onclick = ()=>{
  if (!whole || emptying) return;
  const where = locationArgs(), label = folderName(folder);
  clearSelection();
  emptyLater(where,label,true);
};
$("#selAll").onclick = selectAll;
$("#selRead").onclick = ()=>changeSelected("seen",true);
$("#selUnread").onclick = ()=>changeSelected("seen",false);
$("#selMove").onchange = e=>{ if (e.target.value) changeSelected("move",true,e.target.value); };
$("#selTrash").onclick = trashSelected;
$("#selSpam").onclick = ()=>{ const spam = spamAction(); if (spam) changeSelected("move",true,spam.target); };
document.addEventListener("keydown",e=>{
  if (!live || e.target.closest("input,textarea,select,dialog,[contenteditable]")) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") { e.preventDefault(); selectAll(); }
  else if (!selected.size) return;
  else if (e.key === "Escape") clearSelection();
  else if (e.key === "Delete" && !e.repeat) { e.preventDefault(); trashSelected(); }
});
// Cleaning up: search one folder (without its subfolders), look at the matches, then delete exactly those.
let cleanFound = null, cleanRun = 0;
const cleanup = $("#cleanup");
function cleanReset() {
  cleanFound = null; ++cleanRun;
  $("#cleanDelete").hidden = $("#cleanHint").hidden = true;
  $("#cleanStatus").textContent = "";
  $("#cleanRows").replaceChildren();
  $("#cleanFind").disabled = false;
}
$("#cleanupOpen").onclick = ()=>{
  if (!live || !box.folders) return;
  $("#cleanupForm").reset();
  const choice = $("#cleanFolder");
  choice.replaceChildren();
  for (const [name] of box.folders) choice.add(new Option(folderName(name),name));
  choice.value = folder;
  cleanup.dataset.account = account;
  cleanReset();
  cleanup.showModal();
};
$("#cleanupClose").onclick = ()=>cleanup.close();
cleanup.onclose = cleanReset;
// Whatever was found belongs to the criteria it was found with.
$("#cleanupForm").oninput = e=>{
  if (e.target.id === "cleanAge" && e.target.value) {
    const day = new Date();
    day.setMonth(day.getMonth()-Number(e.target.value));
    $("#cleanUntil").value = [day.getFullYear(),day.getMonth()+1,day.getDate()].map(n=>String(n).padStart(2,"0")).join("-");
    $("#cleanSince").value = "";
  } else if (e.target.id === "cleanSince" || e.target.id === "cleanUntil") $("#cleanAge").value = "";
  cleanReset();
};
$("#cleanupForm").onsubmit = async e=>{
  e.preventDefault();
  cleanReset();
  const run = cleanRun;
  const where = {account:cleanup.dataset.account,folder:$("#cleanFolder").value};
  $("#cleanFind").disabled = true;
  $("#cleanStatus").textContent = "Suche läuft …";
  try {
    const data = await request("/action",{...where,action:"cleanfind",since:$("#cleanSince").value,
      until:$("#cleanUntil").value,sender:$("#cleanSender").value,subject:$("#cleanSubject").value});
    if (run !== cleanRun) return;
    cleanFound = {...where,validity:data.validity,ids:data.ids,total:data.total,permanent:data.permanent};
    const number = data.total === 1 ? "1 Nachricht" : count(data.total)+" Nachrichten";
    $("#cleanStatus").textContent = !data.total ? "Keine passenden Nachrichten." :
      number+" gefunden"+(data.total > data.rows.length ? " (angezeigt: die neuesten "+data.rows.length+")" : "")+".";
    $("#cleanDelete").hidden = !data.total;
    $("#cleanDelete span").textContent = " "+number+(data.permanent ? " endgültig löschen" : " in den Papierkorb");
    $("#cleanHint").hidden = data.permanent || data.total <= 1000;
    $("#cleanForever").textContent = number+" direkt endgültig löschen";
    for (const m of data.rows) {
      const row = element("div","","cleanRow");
      row.append(element("time",date(m.sent)),element("span",m.sender || "Unbekannt","cut"),
        element("span",m.subject || "(Ohne Betreff)","cut"));
      $("#cleanRows").append(row);
    }
  } catch (error) { if (run === cleanRun) $("#cleanStatus").textContent = error.message; }
  finally { if (run === cleanRun) $("#cleanFind").disabled = false; }
};
function cleanRemove(forever) {
  if (!cleanFound) return;
  if (emptying) return toast("Bitte warten, bis der vorige Vorgang ausgeführt ist.");
  const {total,permanent:inTrash,...where} = cleanFound;
  const permanent = inTrash || forever;
  const what = (total === 1 ? "1 Nachricht" : count(total)+" Nachrichten")+" aus „"+folderName(where.folder)+"“";
  cleanup.close();
  // Starts after a moment, in which it can be taken back (no confirmation questions).
  emptying = setTimeout(async ()=>{
    try {
      const result = await request("/action",{...where,action:"cleandelete",forever});
      toast(what+(result.permanent ? " endgültig gelöscht." : " in den Papierkorb verschoben."));
    } catch (error) { toast(error.message); }
    emptying = null;
    if (live && account === where.account) refresh();
  },8000);
  toast(what+(permanent ? " werden in 8 Sekunden endgültig gelöscht." : " kommen in 8 Sekunden in den Papierkorb."),
    "Rückgängig",()=>{ clearTimeout(emptying); emptying = null; });
}
$("#cleanDelete").onclick = ()=>cleanRemove(false);
$("#cleanForever").onclick = ()=>cleanRemove(true);
async function download(key,name,index) {
  try {
    const blob = await request(index === undefined ? "/eml":"/file",{...locationArgs(),key,index},true);
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = name.replace(/[<>:"/\\|?*]/g,"_");
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href),60000);
  } catch (e) { toast(e.message); }
}
// Only PDF and pixel images are shown in the page. The type comes from this list, never from the mail,
// so that an attachment cannot pass itself off as a web page.
const previewTypes = {pdf:"application/pdf",png:"image/png",jpg:"image/jpeg",jpeg:"image/jpeg",
  gif:"image/gif",webp:"image/webp",bmp:"image/bmp"};
function previewType(name) {
  const type = previewTypes[name.split(".").pop().toLowerCase()];
  // Most phone browsers cannot show a PDF inside a page.
  return type === "application/pdf" && navigator.pdfViewerEnabled === false ? undefined : type;
}
const previewDialog = $("#preview");
let previewUrl = "";
async function preview(key,name,index) {
  try {
    const blob = await request("/file",{...locationArgs(),key,index},true);
    const type = previewType(name);
    closePreview();
    previewUrl = URL.createObjectURL(new Blob([blob],{type}));
    const view = element(type === "application/pdf" ? "iframe":"img","");
    view.src = previewUrl;
    view[view.tagName === "IMG" ? "alt":"title"] = name;
    $("#previewName").textContent = name;
    $("#previewBody").replaceChildren(view);
    $("#previewSave").onclick = ()=>download(key,name,index);
    previewDialog.showModal();
  } catch (e) { toast(e.message); }
}
function closePreview() {
  if (previewDialog.open) previewDialog.close();
  $("#previewBody").replaceChildren();
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = "";
}
$("#previewClose").onclick = closePreview;
previewDialog.addEventListener("cancel",e=>{ e.preventDefault(); closePreview(); });
// Keep the same iframe and message actions when switching modes. Moving the
// iframe to another container would reload it and request remote images again.
const mailDialog = $("#mailDialog");
function maximizeMail() {
  if (mailDialog.matches(":modal")) return;
  mailDialog.close();
  mailDialog.showModal();
  mailDialog.scrollTop = 0;
}
function closeMailDialog() {
  if (!mailDialog.matches(":modal")) return;
  mailDialog.close();
  mailDialog.open = true;
}
$("#closeMail").onclick = closeMailDialog;
mailDialog.oncancel = event => {
  event.preventDefault();
  closeMailDialog();
};
async function openMail(m,row) {
  const id = ++mailId;
  $(".row.active")?.classList.remove("active");
  row.classList.add("active");
  main.classList.add("reading");
  $("article").scrollTop = 0;
  reader.textContent = "Laden …";
  const args = {...locationArgs(),key:m.key};
  try {
    const mail = await request("/mail",args);
    if (id !== mailId) return;
    const actions = element("div","","actions");
    reader.replaceChildren(element("h2",mail.subject || "(Ohne Betreff)"),
      element("b",mail.sender),element("p","An "+mail.recipient));
    if (mail.spam) reader.append(element("p","⚠ "+mail.spam,"spamNote"));
    if (mail.cc) reader.append(element("p","Cc "+mail.cc));
    const status = mail.archived === true ? "✓ Archiviert" :
      mail.archived === false ? "Nicht archiviert" : "Archivstatus unbekannt";
    reader.append(element("p",date(mail.sent,true)+" · "+size(mail.size)),
      element("small",mail.user+" / "+folderName(mail.folder)),
      element("span",status,"archiveStatus"),actions);
    if (profiles.some(a=>a.sender)) {
      for (const [label,mode] of [["Antworten","reply"],["Allen antworten","all"],["Weiterleiten","forward"]]) {
        actions.append(button(label,()=>compose(mail,mode,args)));
      }
    }
    if (live) {
      let current = box.folders.find(f=>f[0]===folder);
      if (current?.[2] === "drafts") actions.prepend(button("Entwurf öffnen",()=>compose(mail,"draft",args)));
      async function change(action,value,target) {
        try {
          edits++;
          await request("/action",{...args,action,value,target});
          edits++;
          if (id !== mailId) return;
          current = box.folders.find(f=>f[0]===args.folder);
          if (action === "move") { toast("Verschoben nach "+folderName(target)+"."); refresh(); return; }
          if (action === "star") {
            m.flagged = value;
            star.textContent = value ? "★ Markiert":"☆ Markieren";
            const name = row.querySelector(".cut");
            name.textContent = (value ? "★ ":"")+name.textContent.replace(/^★ /,"");
          } else {
            if (current && current[4] != null && m.unread === value) {
              current[4] = Math.max(0,current[4]+(value ? -1:1)); navigation();
            }
            m.unread = !value;
            row.classList.toggle("unread",m.unread);
            seen.textContent = m.unread ? "Als gelesen":"Als ungelesen";
          }
        } catch (e) { toast(e.message); }
      }
      const star = button(m.flagged ? "★ Markiert":"☆ Markieren",()=>change("star",!m.flagged));
      const seen = button(m.unread ? "Als gelesen":"Als ungelesen",()=>change("seen",m.unread));
      actions.append(star,seen);
      const spam = spamAction();
      if (spam) actions.append(button(spam.label,()=>change("move",true,spam.target)));
      if (box.movable) {
        const move = element("select","");
        move.add(new Option("Verschieben …",""));
        for (const [name] of box.folders) if (name !== folder) move.add(new Option(folderName(name),name));
        move.onchange = () => {
          if (move.value) change("move",true,move.value);
          move.value = "";
        };
        actions.append(move);
        const trash = trashFolder();
        if (trash && trash !== folder) actions.append(button("Papierkorb",()=>change("move",true,trash)));
      }
      if (m.unread) change("seen",true);
    }
    actions.append(button("Maximieren",maximizeMail,"maximizeMail"),
      button("Drucken",()=>window.print()),button("↓ Original (.eml)",()=>download(m.key,m.key+".eml")));
    mail.files.forEach((name,i)=>reader.append(previewType(name) ?
      button("Ansehen: "+name,()=>preview(m.key,name,i)) : button("↓ "+name,()=>download(m.key,name,i))));
    const body = element("div",mail.body || "(Kein Nachrichtentext)","body");
    reader.append(body);
    if (mail.html?.trim()) {
      let allowRemote = false;
      function showHtml() {
        loadImages.hidden = true;
        body.replaceChildren(formatMail(mail.html, mail.images, allowRemote || $("#remoteImages").checked, () => {
          loadImages.hidden = false;
        }));
      }
      const loadImages = button("Externe Bilder laden",()=>{
        allowRemote = true;
        showHtml();
      });
      loadImages.title = "Absender können dadurch erfahren, dass du diese Mail geöffnet hast.";
      loadImages.hidden = true;
      const toggle = button("HTML anzeigen",()=>{
        const formatted = body.classList.toggle("formatted");
        if (formatted) showHtml();
        else { loadImages.hidden = true; body.textContent = mail.body; }
        toggle.textContent = formatted ? "Nur Text":"HTML anzeigen";
      });
      actions.append(toggle, loadImages);
      if ($("#showHtml").checked) toggle.click();
    }
  } catch (e) { if (id === mailId) reader.textContent = e.message; }
}
// Only the fixed shell goes through srcdoc. Rebuild mail nodes in the sandbox
// after its restrictive policy is active, never in the webmail document.
function formatMail(html, images, allowRemote, onBlocked) {
  const frame = document.createElement("iframe");
  frame.title = "HTML-Nachricht";
  frame.setAttribute("sandbox","allow-same-origin allow-popups allow-popups-to-escape-sandbox");
  frame.referrerPolicy = "no-referrer";
  const sources = allowRemote ? "data: https: http:" : "data:";
  frame.srcdoc = `<!doctype html><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src ${sources}; base-uri 'none'; form-action 'none'">
    <meta name="referrer" content="no-referrer">
    <style>
      html{background:white;color:#222;overflow-wrap:anywhere}
      body{margin:0;display:flow-root;font:16px/1.45 Arial,sans-serif}
      /* Mails are made for a narrow column; without it pictures grow with the window. */
      body{max-width:800px!important;margin-inline:auto!important}
      table,img,div,pre{max-width:100%!important;box-sizing:border-box}
      img{object-fit:contain}
      pre{white-space:pre-wrap}
    </style><body></body>`;
  frame.onload = () => {
    frame.onload = null;
    const doc = frame.contentDocument;
    if (!doc) return;
    const source = document.implementation.createHTMLDocument("");
    source.documentElement.innerHTML = html;
    renderMessage(doc,source,images,allowRemote,onBlocked);
    // A mail may tie its height to the window (height:100%), which would keep the frame at its first
    // size and cut the rest off. These rules come after the mail's own.
    // Heights in parts of the window (vh) would let a frame that follows its content grow without end.
    const steady = text => text.replace(/(\d*\.?\d+)[sld]?vh\b/gi,(_,part)=>part*6+"px");
    for (const sheet of doc.querySelectorAll("style")) sheet.textContent = steady(sheet.textContent);
    for (const node of doc.querySelectorAll("[style]")) node.setAttribute("style",steady(node.getAttribute("style")));
    const fixed = doc.createElement("style");
    fixed.textContent = "html,body{height:auto!important;min-height:0!important;max-height:none!important}" +
      "body{display:flow-root!important;overflow:visible!important}";
    doc.head.append(fixed);
    // A mail wider than the window is scaled down as a whole instead of being cut off at the side.
    function fit() {
      const body = doc.body, style = body.style;
      for (const name of ["width","max-width","zoom"]) style.removeProperty(name);
      const room = doc.documentElement.clientWidth, width = body.scrollWidth;
      if (width > body.clientWidth + 1) {
        style.setProperty("width",width+"px","important");
        style.setProperty("max-width",width+"px","important");
        if (width > room) style.setProperty("zoom",String(room/width),"important");
      }
      const box = body.getBoundingClientRect(), zoom = Number(style.zoom) || 1;
      const height = Math.ceil(Math.min(60000,Math.max(60,
        Math.max(box.height,body.scrollHeight*zoom) + Math.max(0,box.top)*2)));
      if (frame.height !== String(height)) frame.height = height;
    }
    const resize = new ResizeObserver(()=>{
      if (!frame.isConnected) return resize.disconnect();
      fit();
    });
    resize.observe(doc.documentElement);
    resize.observe(doc.body);
    frame.contentWindow.addEventListener("pagehide",()=>resize.disconnect(),{once:true});
  };
  return frame;
}
function renderMessage(doc,source,images,allowRemote,onBlocked) {
  const allowed = new Set(("p div span em strong i b u s h1 h2 h3 h4 h5 h6 ul li ol table tbody thead tfoot tr th td "+
    "colgroup col caption blockquote pre code br hr a center font small big sub sup del ins mark section header footer "+
    "main article aside address dl dt dd figure figcaption abbr time wbr").split(" "));
  const attributes = new Set(("class id style title lang dir width height align valign bgcolor color face size "+
    "cellspacing cellpadding border colspan rowspan span nowrap start type role aria-label").split(" "));
  function presentation(clean,n) {
    for (const attr of n.attributes) {
      if (attributes.has(attr.name)) clean.setAttribute(attr.name,attr.value);
    }
    if (n.hasAttribute("background")) {
      if (allowRemote) clean.setAttribute("background",n.getAttribute("background"));
      else onBlocked();
    }
    if (!allowRemote && /url\s*\(/i.test(n.getAttribute("style") || "")) onBlocked();
  }
  presentation(doc.body,source.body);
  for (const original of source.querySelectorAll("style")) {
    const sheet = doc.createElement("style");
    sheet.textContent = original.textContent;
    if (original.media) sheet.media = original.media;
    if (!allowRemote && /url\s*\(/i.test(sheet.textContent)) onBlocked();
    doc.head.append(sheet);
  }
  function copy(parent,source) {
    for (const n of source.childNodes) {
      if (n.nodeType === Node.TEXT_NODE) { parent.append(n.textContent); continue; }
      if (n.nodeType !== Node.ELEMENT_NODE || ["style","script","iframe","object","svg","math","noscript","title"].includes(n.localName)) continue;
      if (n.localName === "img") {
        let src = (n.getAttribute("src") || "").trim();
        const alt = n.getAttribute("alt") || "";
        if (/^cid:/i.test(src)) {
          try {
            const id = decodeURIComponent(src.slice(4)).trim().replace(/^<|>$/g,"").toLowerCase();
            src = Object.hasOwn(images, id) ? images[id] : "";
          } catch { src = ""; }
        }
        if (src.startsWith("//")) src = "https:" + src;
        if (/^https?:\/\//i.test(src)) {
          if (!allowRemote) { onBlocked(); parent.append(alt); continue; }
        } else if (!/^data:image\/(png|jpeg|gif|webp|avif|bmp);base64,/i.test(src)) {
          parent.append(alt);
          continue;
        }
        const img = doc.createElement("img");
        presentation(img,n);
        img.alt = alt;
        img.referrerPolicy = "no-referrer";
        img.src = src;
        parent.append(img);
        continue;
      }
      if (!allowed.has(n.localName)) { copy(parent,n); continue; }
      const clean = doc.createElement(n.localName);
      presentation(clean,n);
      if (n.localName === "a") {
        const href = n.getAttribute("href") || "";
        if (/^https?:\/\//i.test(href)) {
          clean.href = clean.title = href;
          clean.target = "_blank"; clean.rel = "noopener noreferrer";
        }
      }
      copy(clean,n);
      parent.append(clean);
    }
  }
  copy(doc.body,source.body);
}
const editor = $("#editor"), form = $("#message");
const attachmentLimit = 20*1024*1024;
const contacts = new Map();
let attachments = [], dirty = false;
// Splits an address list at commas and semicolons outside quoted names.
const splitAddresses = text => String(text || "").split(/[,;](?=(?:[^"]*"[^"]*")*[^"]*$)/).map(a=>a.trim()).filter(Boolean);
const addressOf = text => (text.match(/<([^<>]*)>\s*$/)?.[1] ?? text).trim();
const validAddress = text => /^[^\s@<>,;"]+@[^\s@<>,;"]+$/.test(addressOf(text));
function rememberContacts(...lists) {
  for (const entry of lists.flatMap(splitAddresses)) {
    if (validAddress(entry) && contacts.size < 2000) contacts.set(addressOf(entry).toLowerCase(),entry);
  }
}
async function loadContacts() {
  try { rememberContacts(...await request("/contacts")); } catch {} // Loaded mails still give suggestions.
  if (editor.open) fillContacts();
}
function fillContacts() {
  $("#contacts").replaceChildren(...[...contacts.values()].sort((a,b)=>a.localeCompare(b,"de")).map(value=>new Option(value,value)));
}
// The stored copy of the message being written. A new object for every message, so that a save
// still under way cannot touch the next one.
let draft = {ref:null,kept:false,saving:null};
let version = 0, savedVersion = 0, autoTimer = 0, autoOff = false;
function changed() { dirty = true; version++; scheduleSave(); }
function scheduleSave() { if (!autoTimer) autoTimer = setTimeout(autosave,15000); }
function newDraft() {
  clearTimeout(autoTimer); autoTimer = 0;
  draft = {ref:null,kept:false,saving:null};
  version = savedVersion = 0;
  $("#saved").textContent = "";
}
async function autosave() {
  autoTimer = 0;
  const current = draft;
  if (autoOff || busy || current.saving || !dirty || version === savedVersion || !$("#from").value) return;
  if (!$("#subject").value.trim() && !$("#body").value.trim()) return;
  // Large attachments would be uploaded again and again.
  if (attachments.reduce((s,f)=>s+f.size,0) > 5*1024*1024) return;
  const account = $("#from").value, at = version;
  const data = {account,action:"draft",reference,subject:$("#subject").value,body:$("#body").value};
  for (const n of ["to","cc","bcc"]) data[n] = recipients[n].peek();
  if (current.ref?.account === account) data.replace = current.ref;
  current.saving = (async ()=>{
    try {
      data.files = await Promise.all(attachments.map(encode));
      const result = await request("/action",data);
      // Without a way to remove the old copy, one is enough.
      if (result.draft) current.ref = {...result.draft,account}; else autoOff = true;
      if (current !== draft) return;
      savedVersion = at;
      $("#saved").textContent = "Entwurf gespeichert "+new Date().toLocaleTimeString("de-DE",{timeStyle:"short"});
    } catch {} // The next change tries again; nothing is lost in the editor.
  })();
  await current.saving;
  current.saving = null;
  if (current === draft && version !== savedVersion) scheduleSave();
}
// A discarded new message must not stay behind as a draft.
async function dropDraft(current) {
  await current.saving;
  const old = current.ref;
  if (!old || current.kept) return;
  current.ref = null; savedVersion = -1;
  try { await request("/action",{account:old.account,action:"discard",replace:old}); } catch {}
}
function recipientField(input) {
  let list = [];
  const box = input.parentElement;
  function render() {
    box.querySelectorAll(".chip").forEach(n=>n.remove());
    list.forEach((entry,i) => {
      const chip = element("span","","chip" + (validAddress(entry) ? "":" invalid"));
      const name = button(entry.replace(/\s*<[^<>]*>\s*$/,"").replace(/^"|"$/g,"") || addressOf(entry),() => {
        commit(); list.splice(i,1); input.value = entry; render(); input.focus();
      });
      name.title = entry + " – zum Bearbeiten anklicken";
      const remove = button("✕",() => { list.splice(i,1); changed(); render(); input.focus(); });
      name.type = remove.type = "button";
      remove.setAttribute("aria-label",addressOf(entry)+" entfernen");
      chip.append(name,remove);
      input.before(chip);
    });
  }
  function commit() {
    const entries = splitAddresses(input.value);
    if (!entries.length) return;
    list.push(...entries); input.value = ""; render();
  }
  input.onkeydown = e => {
    if (e.ctrlKey || e.metaKey) return;
    if (e.key === "Enter") { e.preventDefault(); commit(); }
    else if (e.key === "Tab") commit();
    else if (e.key === "Backspace" && !input.value && list.length) {
      e.preventDefault(); input.value = list.pop(); render();
    }
  };
  input.oninput = e => {
    changed();
    // A separator or a picked suggestion completes the address.
    const picked = e.inputType === "insertReplacementText" || !e.inputType;
    if (/[,;]\s*$/.test(input.value) && (input.value.split('"').length % 2) || picked && [...contacts.values()].includes(input.value)) commit();
  };
  input.onblur = commit;
  box.onclick = e => { if (e.target === box) input.focus(); };
  return {
    peek() { return [...list,...splitAddresses(input.value)].filter(validAddress).join(", "); },
    set(value) { list = splitAddresses(value); input.value = ""; render(); },
    get() { commit(); return list.join(", "); },
    invalid() { commit(); return list.filter(a=>!validAddress(a)); }
  };
}
const recipients = Object.fromEntries(["to","cc","bcc"].map(n=>[n,recipientField($("#"+n))]));
function showRecipientRow(name,show) {
  $("#"+name+"Row").hidden = !show;
  $("#show"+(name==="cc" ? "Cc":"Bcc")).hidden = show;
}
for (const name of ["cc","bcc"]) $("#show"+(name==="cc" ? "Cc":"Bcc")).onclick = () => {
  showRecipientRow(name,true); $("#"+name).focus();
};
function renderAttachments() {
  const total = attachments.reduce((s,f)=>s+f.size,0);
  $("#attachments").hidden = !attachments.length;
  $("#attachList").replaceChildren(...attachments.map((file,i) => {
    const chip = element("span","","chip");
    const remove = button("✕",() => { attachments.splice(i,1); changed(); renderAttachments(); });
    remove.type = "button";
    remove.setAttribute("aria-label",file.name+" entfernen");
    chip.append(element("span",file.name,"cut"),element("small",size(file.size)),remove);
    return chip;
  }));
  $("#attachSize progress").value = total;
  $("#attachSize small").textContent = size(total)+" von 20 MiB";
  $("#attachments").classList.toggle("tooLarge",total > attachmentLimit);
}
function attach(files) {
  if (busy || !files.length) return;
  attachments.push(...files); changed(); renderAttachments();
}
function updateEditor() {
  $("#editorTitle").textContent = $("#subject").value.trim() || "Neue Nachricht";
  const words = $("#body").value.trim().split(/\s+/).filter(Boolean).length;
  $("#words").textContent = words ? words+(words === 1 ? " Wort":" Wörter") : "";
}
function openEditor(minimized=false) {
  editor.close();
  editor.classList.toggle("minimized",minimized);
  if (minimized) editor.show(); else editor.showModal();
}
function closeEditor() {
  editor.close(); form.reset(); attachments = []; dirty = false; newDraft();
}
function discard() {
  if (busy) return;
  if (!dirty) return closeEditor();
  // The form keeps its content until the next message is started.
  clearTimeout(autoTimer); autoTimer = 0;
  editor.close();
  const kept = draft.kept && draft.ref;
  toast(kept ? "Geschlossen. Der Entwurf bleibt erhalten." : "Nachricht verworfen.",
    "Wiederherstellen",()=>{ openEditor(); changed(); });
  dropDraft(draft);
}
function compose(mail,mode,args) {
  if (editor.open) {
    openEditor();
    if (busy || !mail) return;
    if (dirty) return toast("Erst die angefangene Nachricht senden oder schließen.");
    closeEditor();
  }
  form.reset();
  newDraft();
  $("#toast").hidePopover();
  attachments = []; renderAttachments();
  $("#error").textContent = reference = "";
  for (const field of Object.values(recipients)) field.set("");
  showRecipientRow("cc",false); showRecipientRow("bcc",false);
  const from = $("#from");
  from.replaceChildren();
  for (const a of profiles) if (a.sender) from.add(new Option(a.sender,a.key));
  const preferred = mail?.account || account;
  if (preferred && [...from.options].some(o=>o.value===preferred)) from.value = preferred;
  const sender = () => profiles.find(a=>a.key===from.value).sender;
  from.onchange = ()=>$("#copy").checked = !/@(gmail|googlemail)\.com$/i.test(sender());
  from.onchange();
  if (mail) {
    rememberContacts(mail.sender,mail.recipient,mail.cc);
    const forward = mode === "forward", fromDraft = mode === "draft";
    $("#subject").value = (fromDraft ? "" : forward ? "Fwd: " : /^Re:/i.test(mail.subject) ? "" : "Re: ")+mail.subject;
    if (fromDraft) {
      // A formatted draft stays as it is: saving here would turn it into plain text.
      if (!mail.html?.trim()) Object.assign(draft,{ref:{account:from.value,folder:args.folder,key:args.key},kept:true});
      for (const [name,value] of [["to",mail.recipient],["cc",mail.cc],["bcc",mail.bcc]]) recipients[name].set(value);
      $("#body").value = mail.body;
    } else {
      if (!forward) {
        reference = mail.reference;
        recipients.to.set(mail.reply || mail.sender);
        if (mode === "all") {
          const others = splitAddresses([mail.recipient,mail.cc].join(","));
          recipients.cc.set(others.filter(a=>!a.toLowerCase().includes(sender().toLowerCase())).join(", "));
        }
      }
      $("#body").value = "\n\nAm "+date(mail.sent,true)+" schrieb "+mail.sender+":\n> "+mail.body.replace(/\n/g,"\n> ");
    }
    for (const name of ["cc","bcc"]) if (recipients[name].get()) showRecipientRow(name,true);
  }
  fillContacts();
  dirty = false;
  updateEditor();
  openEditor();
  const target = !mail || mode === "forward" ? $("#to") : $("#body");
  target.focus();
  if (target.id === "body") { target.setSelectionRange(0,0); target.scrollTop = 0; }
  if (mail && ["forward","draft"].includes(mode) && mail.files.length) copyAttachments(mail,args);
}
function lock(value) {
  busy = value;
  for (const n of form.elements) n.disabled = value;
}
async function copyAttachments(mail,args) {
  lock(true);
  $("#error").textContent = "Anhänge werden übernommen …";
  try {
    const items = [];
    for (const [index,name] of mail.files.entries()) {
      const blob = await request("/file",{...args,index},true);
      items.push(new File([blob],name));
    }
    attachments = items; renderAttachments();
    $("#error").textContent = "";
  } catch (e) {
    draft.ref = null; // Keep the original, it still has the attachments.
    $("#error").textContent = "Anhänge fehlen. "+e.message;
  }
  finally { lock(false); }
}
function encode(file) {
  return new Promise((resolve,reject)=>{
    const r = new FileReader();
    r.onload = ()=>resolve({name:file.name,data:r.result.split(",")[1]});
    r.onerror = ()=>reject(Error("Anhang nicht lesbar."));
    r.readAsDataURL(file);
  });
}
let toastTimer = 0;
// A popover lies above open dialogs, such as the maximized message.
function toast(message,label,action) {
  const box = $("#toast"), extra = $("#toastAction");
  box.hidePopover();
  $("#toast span").textContent = message;
  extra.hidden = !action;
  extra.textContent = label || "";
  extra.onclick = () => { box.hidePopover(); action(); };
  box.showPopover();
  clearTimeout(toastTimer);
  // Warnings about rejected recipients or a missing copy stay until closed.
  if (!/Abgewiesen|nicht/.test(message)) toastTimer = setTimeout(()=>box.hidePopover(),action ? 15000:6000);
}
$("#toastClose").onclick = ()=>$("#toast").hidePopover();
async function submit(action) {
  if (busy) return;
  if (editor.classList.contains("minimized")) openEditor();
  const data = {account:$("#from").value,action,reference,copy:$("#copy").checked};
  for (const n of ["to","cc","bcc"]) data[n] = recipients[n].get();
  for (const n of ["subject","body"]) data[n] = $("#"+n).value;
  if (attachments.reduce((s,f)=>s+f.size,0) > attachmentLimit) {
    $("#error").textContent = "Maximal 20 MiB Anhänge."; return;
  }
  if (action==="send") {
    const invalid = Object.values(recipients).flatMap(field=>field.invalid());
    const to = [data.to,data.cc,data.bcc].filter(Boolean).join(", ");
    if (invalid.length || !to) {
      $("#error").textContent = invalid.length ? "Bitte Adresse prüfen: "+invalid.join(", ") : "Mindestens eine Empfängeradresse eingeben.";
      $("#to").focus(); return;
    }
  }
  lock(true);
  $("#error").textContent = action==="send" ? "Wird gesendet …":"Speichern …";
  const current = draft;
  try {
    await current.saving;
    if (current.ref?.account === data.account) data.replace = current.ref;
    data.files = await Promise.all(attachments.map(encode));
    const result = await request("/action",data);
    rememberContacts(data.to,data.cc,data.bcc);
    closeEditor();
    toast(result.message);
    if (live) refresh();
  } catch (e) { $("#error").textContent = e.message; }
  finally { lock(false); }
}
editor.oncancel = e=>{ e.preventDefault(); discard(); };
editor.onkeydown = e=>{
  // Handled here: a repeated Escape would otherwise close the dialog despite oncancel.
  if (e.key === "Escape") { e.preventDefault(); discard(); return; }
  if (!(e.ctrlKey || e.metaKey)) return;
  if (e.key === "Enter") { e.preventDefault(); if (!e.repeat) submit("send"); }
  else if (e.key.toLowerCase() === "s") { e.preventDefault(); if (!e.repeat) submit("draft"); }
};
$("#discard").onclick = discard;
$("#minimize").onclick = ()=>openEditor(!editor.classList.contains("minimized"));
$("#editorTitle").onclick = ()=>{ if (editor.classList.contains("minimized")) openEditor(); };
$("#enlarge").onclick = ()=>{
  const large = !editor.classList.contains("large");
  if (editor.classList.contains("minimized")) openEditor();
  editor.classList.toggle("large",large);
};
$("#attachButton").onclick = ()=>$("#files").click();
$("#files").onchange = ()=>{ attach([...$("#files").files]); $("#files").value = ""; };
const hasFiles = e => e.dataTransfer?.types.includes("Files");
editor.ondragover = editor.ondragenter = e=>{
  if (!hasFiles(e)) return;
  e.preventDefault(); $("#drop").hidden = busy;
};
editor.ondragleave = e=>{ if (!editor.contains(e.relatedTarget)) $("#drop").hidden = true; };
editor.ondrop = e=>{
  if (!hasFiles(e)) return;
  e.preventDefault(); $("#drop").hidden = true; attach([...e.dataTransfer.files]);
};
editor.onpaste = e=>{
  // Office copies carry a bitmap besides the text; keep pasting that as text.
  if (!e.clipboardData.files.length || e.clipboardData.types.includes("text/plain")) return;
  e.preventDefault(); attach([...e.clipboardData.files]);
};
for (const id of ["subject","body"]) $("#"+id).oninput = ()=>{ changed(); updateEditor(); };
$("#subject").onkeydown = e=>{ if (e.key === "Enter" && !e.ctrlKey && !e.metaKey) { e.preventDefault(); $("#body").focus(); } };
$("#compose").onclick = ()=>compose();
form.onsubmit = e=>{ e.preventDefault(); submit("send"); };
$("#draft").onclick = ()=>submit("draft");
// Lies over everything, so that a started message survives an expired session.
const login = $("#login");
function showLogin(setup) {
  $("#loginText").textContent = setup;
  $("#loginFields").hidden = !!setup;
  if (login.open) return;
  login.showModal();
  if (!setup) $("#password").focus();
}
login.oncancel = e=>e.preventDefault();
// A repeated Escape would otherwise close the dialog despite oncancel.
login.onkeydown = e=>{ if (e.key === "Escape") e.preventDefault(); };
$("#loginForm").onsubmit = async e=>{
  e.preventDefault();
  if ($("#loginFields").hidden) return location.reload();
  try {
    await request("/login",{password:$("#password").value,remember:$("#stay").checked});
    $("#password").value = "";
    login.close();
    if (main.hidden) start(); else refresh();
  } catch (error) { $("#loginText").textContent = error.message; }
};
$("#logout").onclick = async ()=>{
  try { await request("/logout",{end:true}); location.reload(); }
  catch (error) { toast(error.message); }
};
// The server ends the session after an hour without action: it hears of actions here, at most once a minute.
let acted = false, signedIn = false;
for (const type of ["pointerdown","keydown","wheel","touchstart"]) addEventListener(type,()=>{ acted = true; },{capture:true,passive:true});
setInterval(()=>{
  if (!acted || !signedIn || main.hidden) return;
  acted = false;
  request("/alive",{end:true}).catch(()=>{});
},60000);
async function start() {
  $("#retry").hidden = true;
  try {
    profiles = await request("/profile");
    if (!profiles.length) throw Error("Keine Postfächer freigegeben.");
    await syncSettings();
    signedIn = (await request("/auth")).login;
    $("#logout").hidden = $("#idleBox").hidden = !signedIn;
    $("#startup").hidden = true; main.hidden = false;
    const first = profiles.find(a=>a.sender);
    switchMode(first ? "live:"+first.key : "");
    loadContacts();
  } catch (err) {
    $("#notice").textContent = err.message;
    $("#retry").hidden = false;
  }
}
$("#retry").onclick = start;
$("#accounts").onchange = e=>switchMode(e.target.value);
$("#search").onsubmit = e=>{ e.preventDefault(); query = $("#query").value.trim(); loadList(); };
$("#query").oninput = ()=>{ if (!$("#query").value && query) { query = ""; loadList(); } };
$("#find").onclick = ()=>{
  $("#search").hidden = !$("#search").hidden;
  if (!$("#search").hidden) $("#query").focus();
  else if (query) { query = $("#query").value = ""; loadList(); }
};
$("#filter").onclick = ()=>$("#filters").hidden = !$("#filters").hidden;
$("#filters").onchange = $("#sort").onchange = ()=>loadList();
$("#reset").onclick = ()=>{ resetFilters(); loadList(); };
$("#prev").onclick = ()=>loadList(Math.max(0,offset-40));
$("#next").onclick = ()=>loadList(offset+40);
$("#refresh").onclick = refresh;

$("#menu").onclick = ()=>{
  main.classList.remove("reading");
  main.classList.toggle(matchMedia("(max-width:1000px)").matches ? "folders":"collapsed");
};
$("#back").onclick = ()=>main.classList.remove("reading");
$("#settings").onclick = ()=>$("#prefs").showModal();
$("#prefs .primary").onclick = ()=>$("#prefs").close();
$("#full").onclick = async ()=>{
  try { if (document.fullscreenElement) await document.exitFullscreen(); else await main.requestFullscreen(); }
  catch { toast("Vollbild ist in diesem Browser nicht verfügbar."); }
};
const checkboxes = ["auto","showHtml","remoteImages"];
for (const id of checkboxes) $("#"+id).onchange = e=>remember(id,e.target.checked);
$("#idle").onchange = e=>remember("idle",e.target.value);

// Name, background, message, sidebar, selection, header, profile, accent, light mode
const themes = [
  ["Petrol","172024","20282b","273336","314747","285657","356565","9cd8d0"],
  ["Mitternacht","090f20","101931","19243c","213760","193765","274579","9bc5ff"],
  ["Graphit","141414","202020","292929","3c3c3c","353535","484848","dedede"],
  ["Nordlicht","101922","192a35","213743","25505a","17535a","24626a","7ff2dc"],
  ["Nebelblau","171e28","212d3e","28374b","364d66","344f70","425e80","b9dafe"],
  ["Tannenwald","101c18","192920","20352b","304d3c","23513c","316149","9be5b6"],
  ["Moos","191e14","252c1c","303825","424e31","45572b","536537","cde88b"],
  ["Aubergine","1b1220","281c30","35243e","503357","553261","693e77","edbbff"],
  ["Lavendel","18162a","24213b","302d49","454068","494179","59518b","ccc4ff"],
  ["Bordeaux","200f17","301a22","3a222e","542f41","6b253e","81384f","ffaec7"],
  ["Kupfer","211713","2f221c","3d2c24","53392c","703d26","824c32","ffbd93"],
  ["Espresso","191411","28201b","362b23","4a3c30","533b2a","694d39","e9c599"],
  ["Bernstein","1e1a12","2b261b","38301f","4c4026","65501e","76602c","ffda76"],
  ["Ozean","071a26","0e2838","123447","174960","075077","155e84","84dfff"],
  ["Kobalt","0d1226","171e37","212a48","2c4070","23479a","3259ad","93bbff"],
  ["Koralle","211619","302124","3b292c","523637","763632","89443f","ffafa2"],
  ["Schwarz","000000","080808","111111","242424","151515","222222","ffffff"],
  ["Indigo","11112a","1a1a3a","232350","33336c","30308a","3d3da0","b9bcff"],
  ["Polarnacht","0b141c","12202b","192c3a","243f52","1d4660","285872","a6dcff"],
  ["Tiefsee","03161a","082329","0d3038","144650","09525c","10656f","6ee7ee"],
  ["Smaragd","061a14","0c2a20","12382b","1a4f3c","0d5c43","147052","6ff0bc"],
  ["Oliv","1a190f","282618","353220","4a462c","555025","67612f","e4dc86"],
  ["Schiefer","15191d","20262c","2a323a","3a4550","3b4a58","4a5b6b","c3d5e6"],
  ["Anthrazit","181a1b","232627","2e3233","3d4344","3c4446","4b5456","a8e0d4"],
  ["Pflaume","1d0f1a","2d1a28","3b2335","52304a","662650","7b3362","ffb3e2"],
  ["Kirsche","1f0d10","30171b","3e1f25","582c34","7a1f2e","8f2d3d","ffb0b8"],
  ["Rost","1f130e","2f1e16","3e281d","583728","7a331c","8c4127","ffb59a"],
  ["Karamell","1d160d","2c2215","3a2d1c","524027","6b4a17","7d5a22","ffcf87"],
  ["Flieder","1b1621","29222f","372e3f","4b3f57","5a456e","6b5482","e0c8fa"],
  ["Stahlblau","0f1721","182432","203043","2d435c","2a4f75","376089","a8d0ff"],
  ["Neon","09090f","12121c","1b1b2a","2a2a42","3a1d6e","48287f","5cffd0"],
  ["Basalt","121212","1b1b1b","242424","363636","303030","404040","cfcfcf"],
  ["Asche","1d1d1d","272727","313131","434343","4a4a4a","585858","e2e2e2"],
  ["Rauch","202224","2b2d30","35383b","44484c","50545a","5e636a","d5dade"],
  ["Stahlgrau","14171a","1e2226","282d32","394047","46505a","545f6a","c2ced8"],
  ["Kiesel","1a1918","252322","2f2d2b","42403d","524e4a","605b56","dcd5cc"],
  ["Beton","272727","323232","3a3a3a","454545","5c5c5c","666666","ececec"],
  ["Papier","eeeeee","ffffff","e2e2e2","e4efee","396d6d","457676","265e5e",true],
  ["Porzellan","e4ecf7","ffffff","d7e4f6","c4dbfc","234573","315589","204780",true],
  ["Sand","f2eade","fffcf5","eae0cb","e4d3b2","604834","73583f","654124",true],
  ["Schnee","eef1f4","ffffff","e4e9ee","dae8f4","2f5d7c","3d6c8c","1f5276",true],
  ["Minze","e6f3ee","fbfffd","d8ebe3","d0ede2","1f6650","2d735d","175a45",true],
  ["Rosenblüte","f8ebee","fffbfc","f6e1e6","fddfe7","8a3450","98435f","84294a",true],
  ["Lindgrün","eef3e2","fdfff8","e3ebd0","deecc2","4a6320","587230","3f5718",true],
  ["Himmel","e5f1fb","fbfdff","d7e9f9","d1eaff","1d5a8c","2b689a","14507f",true],
  ["Pfirsich","fbede4","fffaf6","f8e3d5","ffe1cd","8f4422","9c522f","803816",true],
  ["Nebel","ededed","fbfbfb","ececec","e6e6e6","4f4f4f","5f5f5f","404040",true],
  ["Silber","dfe1e3","ffffff","eaecee","e6e9ec","566069","646e77","3d474f",true],
  ["Zement","d6d6d6","f2f2f2","e8e8e8","e6e6e6","3a3a3a","4a4a4a","333333",true],
  ["Perlgrau","e9e7e4","fdfcfb","eeece9","eae7e3","625d57","6f6a63","4a453f",true]
];
const fonts = ["Segoe UI","Arial","Calibri","Verdana","Tahoma","Trebuchet MS","Georgia","Times New Roman","Consolas","Courier New","Systemschrift"];
const root = document.documentElement;
const theme = $("#theme"), font = $("#font"), scale = $("#scale");
// The PC keeps the view settings, so every browser looks the same. The copy in
// this browser is only used until they have arrived.
const stored = new Map();
let unsent = {}, sendTimer = 0, applying = false, synced = false;
function preference(key) {
  if (stored.has(key)) return stored.get(key);
  try { return localStorage.getItem("view."+key); } catch { return null; }
}
function cache(key,value) {
  stored.set(key,value);
  try { localStorage.setItem("view."+key,value); } catch {}
}
function remember(key,value) {
  value = String(value);
  if (preference(key) === value) return;
  cache(key,value);
  if (!applying) send(key,value);
}
function send(key,value) {
  unsent[key] = value;
  clearTimeout(sendTimer);
  sendTimer = setTimeout(flush,500);
}
async function flush() {
  const changes = unsent;
  unsent = {};
  try { await request("/prefs",changes); }
  catch { unsent = {...changes,...unsent}; sendTimer = setTimeout(flush,15000); }
}
// Settings this browser already had are taken over once, if the PC has none for them.
function localSettings() {
  const defaults = {theme:"Petrol",font:"Segoe UI",size:"15",layout:"right",sidebar:"20",split:"38",
    controls:"normal",compact:"false",multi:"false",idle:"60"};
  for (const id of checkboxes) defaults[id] = String($("#"+id).defaultChecked);
  const found = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i).replace(/^view\./,"");
      const value = localStorage.getItem("view."+key);
      if (key.startsWith("avatar.") || key in defaults && value !== defaults[key]) found[key] = value;
    }
  } catch {}
  return found;
}
async function syncSettings() {
  if (Object.keys(unsent).length) return;
  let server;
  try { server = await request("/prefs"); } catch { return; }
  if (Object.keys(unsent).length) return;
  if (!synced) {
    for (const [key,value] of Object.entries(localSettings())) if (!(key in server)) send(key,value);
    synced = true;
  }
  const changed = Object.entries(server).filter(([key,value])=>preference(key) !== value);
  for (const [key,value] of Object.entries(server)) cache(key,value);
  if (changed.length) applySettings();
}
document.addEventListener("visibilitychange",()=>{ if (!document.hidden && !main.hidden) syncSettings(); });
window.addEventListener("focus",()=>{ if (!main.hidden) syncSettings(); });
// Designs only set colours. Layout and font are the same for all of them.
// Pane order, folder width (% of window), list share (% of remaining space), controls, compact rows.
const defaultLayout = ["right",20,38,"normal",false];
const layout = $("#layout"), sidebar = $("#sidebar"), split = $("#split");
const controls = $("#controls"), compact = $("#compact");
const previews = new Map();
// Up to 1.34.0 these were stored per design: keep what the last used design had.
function adoptViewSettings(name) {
  if (preference("global")) return;
  for (const key of ["font","size","layout","sidebar","split","controls","compact"]) {
    const value = preference(key+"."+name);
    if (value !== null) remember(key,value);
  }
  remember("global","1");
}
function layoutValues() {
  const defaults = defaultLayout;
  const read = preference;
  const number = (key,min,max,index) => {
    const value = Number(read(key));
    return Number.isInteger(value) && value >= min && value <= max ? value : defaults[index];
  };
  const choice = (select,index) => Array.from(select.options).some(o=>o.value===read(select.id))
    ? read(select.id) : defaults[index];
  const dense = read("compact");
  return [choice(layout,0),number("sidebar",10,40,1),number("split",20,75,2),
          choice(controls,3),dense === null ? defaults[4] : dense === "true"];
}
function setLayout(node,[order,width,share,size,dense]) {
  node.dataset.layout = order;
  node.dataset.controls = size;
  node.classList.toggle("compact",dense);
  node.style.setProperty("--folders",width+"%");
  node.style.setProperty("--list",share+"fr");
  node.style.setProperty("--reading",(100-share)+"fr");
}
for (const [name,,paper,side,,top,,accent] of themes) {
  theme.add(new Option(name,name));
  const tile = button("",()=>{ theme.value = name; applyTheme(); },"tile");
  const mini = element("span","","mini");
  mini.setAttribute("aria-hidden","true");
  for (const [part,color] of Object.entries({foldersPane:side,toolbar:top,inbox:paper,letter:paper})) {
    const pane = element("span","",part);
    pane.style.backgroundColor = "#"+color;
    mini.append(pane);
  }
  mini.style.color = "#"+accent;
  tile.append(mini,name);
  previews.set(name,mini);
  $("#gallery").append(tile);
}
function updateLayout(save) {
  const values = [layout.value,sidebar.value,split.value,controls.value,compact.checked];
  setLayout(root,values);
  for (const mini of previews.values()) setLayout(mini,values);
  $("#splitLabel").textContent = ["top","bottom"].includes(layout.value) ? "Listenhöhe" : "Listenbreite";
  for (const slider of [sidebar,split]) {
    $('output[for="'+slider.id+'"]').value = slider.value+" %";
  }
  if (save) [layout,sidebar,split,controls,compact].forEach((input,i)=>
    remember(input.id,values[i]));
  requestAnimationFrame(placeHandles);
}
// The borders between the three panes can be dragged on large screens. The handles
// lie over the borders, wherever the chosen arrangement has put them.
const wide = matchMedia("(min-width:1001px)");
const handles = ["sidebar","split"].map(name => {
  const node = element("div","","sizer");
  node.title = "Ziehen ändert die Größe, Doppelklick setzt sie zurück";
  node.hidden = true;
  main.append(node);
  node.onpointerdown = e => {
    if (e.button) return;
    e.preventDefault();
    node.setPointerCapture(e.pointerId);
    const order = layout.value, upright = name === "split" && ["top","bottom"].includes(order);
    const all = main.getBoundingClientRect();
    const list = $("section").getBoundingClientRect(), mail = $("article").getBoundingClientRect();
    // The edge of the list that stays where it is while the other one moves.
    const fixed = upright ? (order === "bottom" ? list.top : list.bottom) : (order === "left" ? list.right : list.left);
    const total = upright ? list.height+mail.height : list.width+mail.width;
    node.onpointermove = move => {
      if (name === "sidebar") {
        sidebar.value = Math.round(100*(order === "mirror" ? all.right-move.clientX : move.clientX-all.left)/all.width);
      } else {
        split.value = Math.round(100*Math.abs((upright ? move.clientY : move.clientX)-fixed)/total);
      }
      updateLayout(true);
    };
  };
  node.onlostpointercapture = () => { node.onpointermove = null; };
  node.ondblclick = () => {
    const input = name === "sidebar" ? sidebar : split;
    input.value = defaultLayout[name === "sidebar" ? 1 : 2];
    updateLayout(true);
  };
  return node;
});
function placeHandles() {
  const order = layout.value, shown = wide.matches && !main.hidden;
  const [folders,border] = handles;
  folders.hidden = !shown || main.classList.contains("collapsed");
  border.hidden = !shown;
  if (!shown) return;
  const side = $("aside").getBoundingClientRect(), list = $("section").getBoundingClientRect();
  const put = (node,upright,at,from,length) => {
    node.classList.toggle("across",upright);
    Object.assign(node.style,upright ? {left:from+"px",top:at-3+"px",width:length+"px",height:""} :
      {left:at-3+"px",top:from+"px",height:length+"px",width:""});
  };
  put(folders,false,order === "mirror" ? side.left : side.right,side.top,side.height);
  if (order === "top" || order === "bottom") put(border,true,order === "top" ? list.top : list.bottom,list.left,list.width);
  else put(border,false,order === "left" ? list.left : list.right,list.top,list.height);
}
const panes = new ResizeObserver(placeHandles);
for (const node of [main,$("aside"),$("section"),$("article")]) panes.observe(node);
function loadLayout(values,save=false) {
  [layout.value,sidebar.value,split.value,controls.value,compact.checked] = values;
  updateLayout(save);
}
for (const input of [layout,sidebar,split,controls,compact]) input.oninput = ()=>updateLayout(true);
$("#resetLayout").onclick = ()=>loadLayout(defaultLayout,true);
for (const name of fonts) {
  const option = new Option(name,name);
  option.style.fontFamily = fontFamily(name);
  font.add(option);
}
function fontFamily(name) {
  if (name === "Systemschrift") return "system-ui,sans-serif";
  const fallback = ["Georgia","Times New Roman"].includes(name) ? "serif" :
    ["Consolas","Courier New"].includes(name) ? "monospace" : "sans-serif";
  return '"'+name+'",'+fallback;
}
function typography() {
  root.style.fontFamily = fontFamily(font.value);
  root.style.fontSize = scale.value+"px";
  $("#pixels").value = scale.value+" px";
  remember("font",font.value);
  remember("size",scale.value);
}
function applyTheme() {
  const palette = themes[theme.selectedIndex];
  for (const [name,mini] of previews) mini.parentElement.setAttribute("aria-pressed",String(name===theme.value));
  root.classList.toggle("dark",!palette[8]);
  ["bg","paper","side","active","top","profile","accent"].forEach((key,i)=>{
    root.style.setProperty("--"+key,"#"+palette[i+1]);
  });
  remember("theme",theme.value);
}
theme.onchange = applyTheme;
font.onchange = scale.oninput = typography;
$("#resetFont").onclick = ()=>{
  font.selectedIndex = 0;
  scale.value = "15";
  typography();
};
function applySettings() {
  applying = true;
  theme.value = preference("theme") || (preference("dark")==="false" ? "Papier":"Petrol");
  if (theme.selectedIndex < 0) theme.selectedIndex = 0;
  adoptViewSettings(theme.value);
  loadLayout(layoutValues());
  font.value = fonts.includes(preference("font")) ? preference("font") : fonts[0];
  scale.value = preference("size") || "15";
  typography();
  applyTheme();
  const wanted = preference("multi") === "true";
  if (wanted !== multi) setMulti(wanted);
  for (const id of checkboxes) {
    const saved = preference(id), input = $("#"+id);
    input.checked = saved === null ? input.defaultChecked : saved === "true";
  }
  const idle = $("#idle");
  idle.value = preference("idle") || "60";
  if (idle.selectedIndex < 0) idle.value = "60";
  showAvatar(avatarOwner);
  applying = false;
}
applySettings();
start();
