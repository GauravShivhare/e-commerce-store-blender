const labels = { tops: 'Tops', bottoms: 'Bottoms', dresses: 'Dresses', accessories: 'Accessories' };
const icon = '<svg viewBox="0 0 24 24" width="27" height="27" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 4.5H5.8a1.8 1.8 0 0 0-1.8 1.8v12a1.8 1.8 0 0 0 1.8 1.8h12a1.8 1.8 0 0 0 1.8-1.8V11"/><path d="m4.5 16.8 4.6-4.7 4.3 4.3 2.4-2.5 3.6 3.6M19.5 3v5M17 5.5h5"/><circle cx="8.3" cy="8.6" r="1.2"/></svg>';

function node(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function button(text, className) {
  const el = node('button', className, text);
  el.type = 'button';
  return el;
}

function field(caption, input) {
  const label = node('label', 'studio-field');
  label.append(node('span', '', caption), input);
  return label;
}

function categories(selected) {
  const select = node('select', 'studio-input');
  if (selected === 'auto') select.add(new Option('Detect automatically', 'auto'));
  for (const [value, text] of Object.entries(labels)) select.add(new Option(text, value));
  select.value = selected;
  return select;
}

async function api(path, method = 'GET', payload) {
  const options = { method, credentials: 'same-origin' };
  if (payload !== undefined) {
    options.headers = { 'Content-Type': 'application/json' };
    options.body = JSON.stringify(payload);
  }
  const response = await fetch('/api/' + path, options);
  let result;
  try { result = await response.json(); }
  catch { throw Error('The local studio server is unavailable. Open the store with Start Mera Kapda.cmd.'); }
  if (!response.ok) throw Error(result.error || 'This change could not be saved.');
  return result;
}

function readPhoto(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = () => reject(Error('The selected photo could not be read.'));
    reader.readAsDataURL(file);
  });
}

function liveText() {
  const status = node('p', 'studio-status');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  return status;
}

function setStatus(status, message, error = false) {
  status.textContent = message;
  status.classList.toggle('studio-error', error);
}

function showLogin(root, ready) {
  const intro = node('p', 'studio-intro', 'Enter the studio key shown in the local storefront launcher to manage garments.');
  const form = node('form', 'studio-form');
  const key = node('input', 'studio-input');
  key.type = 'password';
  key.required = true;
  key.autocomplete = 'current-password';
  const submit = node('button', 'studio-primary', 'Open studio');
  const status = liveText();
  form.append(field('Studio key', key), submit, status);
  form.onsubmit = async (event) => {
    event.preventDefault();
    submit.disabled = true;
    try {
      await api('studio/login', 'POST', { key: key.value.trim() });
      await ready();
    } catch (err) { setStatus(status, err.message, true); }
    finally { submit.disabled = false; }
  };
  root.replaceChildren(intro, form);
}

function catalogList(section, catalog, update, onInspect) {
  section.replaceChildren();
  const heading = node('div', 'studio-section-heading');
  heading.append(node('h3', '', 'On display'), node('span', 'studio-count', String(catalog.products.length)));
  section.append(heading);
  if (!catalog.products.length) {
    section.append(node('p', 'studio-empty', 'New garments will appear here after they are placed in the store.'));
    return;
  }
  for (const product of [...catalog.products].reverse()) {
    const row = node('article', 'studio-item');
    const thumb = node('img', 'studio-thumb');
    thumb.src = product.imageUrl;
    thumb.alt = '';
    const body = node('div', 'studio-item-body');
    const info = node('span', 'studio-item-sub', labels[product.category] + ' · Position ' + (product.slot + 1));
    body.append(node('strong', 'studio-product-title', product.name), info);
    const actions = node('div', 'studio-actions');
    const edit = button('Manage', 'studio-text-action');
    const status = liveText();
    const drawer = node('div', 'studio-edit');
    drawer.hidden = true;
    const choose = categories(product.category);
    const move = button('Move', 'studio-small');
    const remove = button('Remove', 'studio-text-action studio-remove');
    const confirm = button('Confirm removal', 'studio-text-action studio-remove');
    confirm.hidden = true;
    const cancel = button('Cancel', 'studio-text-action');
    cancel.hidden = true;
    const actionRow = node('div', 'studio-edit-row');
    const controls = [choose, move, remove, confirm, cancel, edit];
    move.disabled = true;
    choose.onchange = () => { move.disabled = choose.value === product.category; };
    edit.onclick = () => {
      drawer.hidden = !drawer.hidden;
      edit.textContent = drawer.hidden ? 'Manage' : 'Close';
      edit.setAttribute('aria-expanded', String(!drawer.hidden));
    };
    edit.setAttribute('aria-expanded', 'false');
    const ask = enabled => {
      confirm.hidden = cancel.hidden = !enabled;
      remove.hidden = enabled;
      setStatus(status, enabled ? 'Permanently remove this uploaded garment from the store?' : '');
    };
    remove.onclick = () => ask(true);
    cancel.onclick = () => ask(false);
    const save = async (method, payload) => {
      controls.forEach(el => { el.disabled = true; });
      setStatus(status, 'Updating the display…');
      try { await update(await api('products/' + product.id, method, payload)); }
      catch (err) { setStatus(status, err.message, true); }
      finally {
        controls.forEach(el => { el.disabled = false; });
        move.disabled = choose.value === product.category;
      }
    };
    move.onclick = () => save('PATCH', { category: choose.value });
    confirm.onclick = () => save('DELETE');
    const download = node('a', 'studio-text-action', 'Download 3D model');
    download.href = product.modelUrl;
    download.download = product.name + '.glb';
    actionRow.append(move, download, remove, confirm, cancel);
    drawer.append(field('Display category', choose), actionRow, status);
    if(onInspect){
      const inspect=button('View 3D','studio-text-action');
      inspect.onclick=()=>onInspect(product);
      actions.append(inspect);
    }
    actions.append(edit);
    row.append(thumb, body, actions, drawer);
    section.append(row);
  }
}

async function showStudio(root, onChange, onInspect) {
  let catalog = await api('catalog');
  const intro = node('p', 'studio-intro', 'Upload a front-facing garment photo to create a 3D display piece and place it in the collection.');
  const form = node('form', 'studio-form');
  const drop = node('label', 'studio-drop');
  const file = node('input', 'studio-file');
  file.type = 'file';
  file.accept = 'image/jpeg,image/png,image/webp';
  file.setAttribute('aria-label', 'Choose a garment photo');
  const iconBox = node('span', 'studio-drop-icon');
  iconBox.innerHTML = icon;
  const dropText = node('strong', '', 'Choose a garment photo');
  const dropNote = node('span', 'studio-drop-note', 'or drop it here · JPG, PNG, WebP · 8 MB max');
  const thumb = node('img', 'studio-selected');
  thumb.alt = 'Selected garment photo';
  thumb.hidden = true;
  const textGroup = node('span', 'studio-drop-text');
  textGroup.append(dropText, dropNote);
  drop.append(file, iconBox, thumb, textGroup);
  const name = node('input', 'studio-input');
  name.maxLength = 80;
  name.placeholder = 'e.g. Sand linen blouse';
  const category = categories('auto');
  const fieldRow = node('div', 'studio-fields');
  fieldRow.append(field('Product name', name), field('Category', category));
  const about = node('details', 'studio-about');
  about.append(node('summary', '', 'Photo and model details'), node('p', '', 'Use one item on a plain contrasting background or a transparent PNG. The photo supplies the front texture and outline. Thickness, folds and the plain reverse are estimated. Automatic placement uses the item name or outline. You can change its category at any time.'));
  const submit = node('button', 'studio-primary', 'Create & place garment');
  submit.disabled = true;
  const status = liveText();
  const list = node('section', 'studio-list');
  const update = async next => {
    catalog = next;
    catalogList(list, catalog, update, onInspect);
    if (onChange) return onChange(catalog);
  };
  let selected;
  let previewData;
  let busy = false;
  let selection = 0;
  const chooseFile = async (picked) => {
    if (!picked || busy) return;
    const current = ++selection;
    selected = null;
    previewData = null;
    submit.disabled = true;
    thumb.hidden = true;
    iconBox.hidden = false;
    dropText.textContent = 'Choose a garment photo';
    dropNote.textContent = 'or drop it here · JPG, PNG, WebP · 8 MB max';
    if (picked.size > 8 * 1024 * 1024 || !['image/jpeg', 'image/png', 'image/webp'].includes(picked.type)) {
      setStatus(status, 'Choose a JPEG, PNG, or WebP photo up to 8 MB.', true);
      return;
    }
    try {
      const data = await readPhoto(picked);
      if (current !== selection) return;
      selected = picked;
      previewData = data;
      thumb.src = 'data:' + picked.type + ';base64,' + data;
      thumb.hidden = false;
      iconBox.hidden = true;
      dropText.textContent = picked.name;
      dropNote.textContent = 'Choose a different photo';
      if (!name.value.trim()) name.value = picked.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim().slice(0, 80);
      submit.disabled = false;
      setStatus(status, '');
    } catch (err) { setStatus(status, err.message, true); }
  };
  file.onchange = () => chooseFile(file.files[0]);
  drop.ondragover = event => { event.preventDefault(); if (!busy) drop.classList.add('studio-hover'); };
  drop.ondragleave = () => drop.classList.remove('studio-hover');
  drop.ondrop = event => {
    event.preventDefault();
    drop.classList.remove('studio-hover');
    chooseFile(event.dataTransfer.files[0]);
  };
  form.onsubmit = async event => {
    event.preventDefault();
    if (busy || !selected) return;
    if (!name.value.trim()) {
      setStatus(status, 'Enter a product name.', true);
      name.focus();
      return;
    }
    busy = true;
    [submit, file, name, category].forEach(el => { el.disabled = true; });
    submit.textContent = 'Creating model…';
    setStatus(status, 'Tracing the outline, building the mesh and placing your garment…');
    try {
      const next = await api('products', 'POST', {
        name: name.value.trim(), category: category.value, fileName: selected.name, image: previewData
      });
      const added = next.products.find(p => p.id === next.productId);
      selected = previewData = null;
      thumb.removeAttribute('src');
      thumb.hidden = true;
      iconBox.hidden = false;
      dropText.textContent = 'Choose a garment photo';
      dropNote.textContent = 'or drop it here · JPG, PNG, WebP · 8 MB max';
      form.reset();
      const displayed=await update(next);
      const position=labels[added.category]+', position '+(added.slot+1)+'.';
      setStatus(status, displayed===false ? added.name+' was saved to '+position+' The viewer will retry loading the model.' : added.name+' is on display in '+position);
    } catch (err) { setStatus(status, err.message, true); }
    finally {
      busy = false;
      [file, name, category].forEach(el => { el.disabled = false; });
      submit.disabled = !selected;
      submit.textContent = 'Create & place garment';
    }
  };
  form.append(drop, fieldRow, about, submit, status);
  catalogList(list, catalog, update, onInspect);
  root.replaceChildren(intro, form, list);
}

export async function mountAdmin(container, { onChange, onInspect } = {}) {
  if (!document.querySelector('link[data-merakapda-studio]')) {
    const css = node('link');
    css.dataset.merakapdaStudio = '';
    css.rel = 'stylesheet';
    css.href = new URL('./admin.css', import.meta.url).href;
    document.head.append(css);
  }
  const root = node('div', 'mk-studio');
  root.append(node('p', 'studio-intro', 'Opening the studio…'));
  container.replaceChildren(root);
  try {
    const session = await api('session');
    const ready = () => showStudio(root, onChange, onInspect);
    if (session.admin) await ready();
    else showLogin(root, ready);
  } catch (err) {
    const status = liveText();
    setStatus(status, err.message, true);
    root.replaceChildren(status);
  }
}
