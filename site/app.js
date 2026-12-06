const state = {
  photos: [],
  ioty: [],
  iotyVisible: [],
  visible: [],
  currentPage: 1,
  pageSize: (window.matchMedia('(max-width: 768px)').matches && new URLSearchParams(location.search).get('embed') !== '1') ? 12 : 25,
  lightboxIndex: 0,
  mode: 'members'
};

const embeddedMode = new URLSearchParams(location.search).get('embed') === '1';

if(embeddedMode){
  document.body.classList.add('embed-mode');
}

const isMobileStandalone = window.matchMedia('(max-width: 768px)').matches && !embeddedMode;

const $ = id => document.getElementById(id);
const gallery = $('gallery');
const iotyGallery = $('iotyGallery');
const memberSelect = $('memberSelect');
const yearSelect = $('yearSelect');
const monthSelect = $('monthSelect');
const subjectSelect = $('subjectSelect');
const resultSelect = $('resultSelect');

function esc(value=''){
  return String(value).replace(/[&<>"']/g, c => ({
    '&':'&amp;',
    '<':'&lt;',
    '>':'&gt;',
    '"':'&quot;',
    "'":'&#39;'
  })[c]);
}

function displayTitle(value=''){
  let title = String(value).trim();

  // Strip leading competition/member prefix.
  title = title.replace(/^(?:[SO][\s_-]*)?\d{3}(?:[\s_-]+|$)/i, '');

  // Convert filename-style underscores to spaces.
  title = title.replace(/_+/g, ' ');

  return title.replace(/\s+/g, ' ').trim();
}

function isAward(result=''){
  return result.trim().toLowerCase() !== 'accepted';
}

function niceDate(value){
  if(!value) return '';

  const d = new Date(
    value + (value.length === 10 ? 'T00:00:00' : '')
  );

  if(Number.isNaN(d.getTime())) return value;

  return new Intl.DateTimeFormat('en-AU',{
    month:'short',
    year:'numeric'
  }).format(d);
}

const monthOrder = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December'
];

function competitionLabel(photo){
  const bits = [];

  if(photo.competitionMonth){
    bits.push(photo.competitionMonth);
  }

  if(photo.competitionYear){
    bits.push(photo.competitionYear);
  }

  return bits.join(' ') || photo.competition;
}

function subjectFor(photo){
  return photo.setSubject || '';
}

function card(photo, index, target='members'){
  const award = isAward(photo.result);

  return `<article class="card">
    <div class="imgbox"
         data-index="${index}"
         data-target="${target}"
         tabindex="0"
         role="button"
         aria-label="Enlarge ${esc(displayTitle(photo.title))}">

      <img src="${esc(photo.image)}"
           alt="${esc(displayTitle(photo.title))} by ${esc(photo.member)}"
           loading="lazy">

      <span class="zoom-hint">Click to enlarge</span>
    </div>

    <div class="card-body">
      <h3 class="card-title">
        ${esc(displayTitle(photo.title))}
      </h3>

      <div class="member">
        ${esc(photo.member)}
      </div>

      <div class="meta">
        ${esc(competitionLabel(photo))}
        ${subjectFor(photo) ? ` · Set subject: ${esc(subjectFor(photo))}` : ''}
        <br>${esc(photo.section)}
      </div>

      <span class="result ${award ? 'award' : ''}">
        ${esc(photo.result)}
      </span>
    </div>
  </article>`;
}

/* =====================================================
   MEMBER GALLERIES - FILTERS
   ===================================================== */

function populateFilters(){
  const params = new URLSearchParams(
    location.hash.replace(/^#/,'')
  );

  memberSelect.dataset.pending = params.get('member') || '';
  yearSelect.dataset.pending = params.get('year') || '';
  monthSelect.dataset.pending = params.get('month') || '';
  subjectSelect.dataset.pending = params.get('subject') || '';

  refreshFacetOptions(true);
}

function currentFilters(){
  return {
    member: memberSelect.value || memberSelect.dataset.pending || '',
    year: yearSelect.value || yearSelect.dataset.pending || '',
    month: monthSelect.value || monthSelect.dataset.pending || '',
    subject: subjectSelect.value || subjectSelect.dataset.pending || '',
    result: resultSelect.value || ''
  };
}

function matchesFilters(photo, filters, ignore=''){

  if(
    ignore !== 'member' &&
    filters.member &&
    photo.member !== filters.member
  ) return false;

  if(
    ignore !== 'year' &&
    filters.year &&
    String(photo.competitionYear) !== String(filters.year)
  ) return false;

  if(
    ignore !== 'month' &&
    filters.month &&
    photo.competitionMonth !== filters.month
  ) return false;

  if(
    ignore !== 'subject' &&
    filters.subject &&
    subjectFor(photo) !== filters.subject
  ) return false;

  if(ignore !== 'result' && filters.result){

    if(
      filters.result === 'award' &&
      !isAward(photo.result)
    ) return false;

    if(
      filters.result === 'Accepted' &&
      photo.result !== 'Accepted'
    ) return false;
  }

  return true;
}

function setSelectOptions(
  select,
  values,
  allLabel,
  currentValue,
  formatter=v=>v
){
  const options = [
    `<option value="">${allLabel}</option>`
  ].concat(
    values.map(v=>
      `<option value="${esc(v)}">${esc(formatter(v))}</option>`
    )
  );

  select.innerHTML = options.join('');

  if(
    currentValue &&
    values.map(String).includes(String(currentValue))
  ){
    select.value = String(currentValue);
  }else{
    select.value = '';
  }

  delete select.dataset.pending;
}

function availableValues(ignore, getter, sorter){

  const filters = currentFilters();

  const values = [...new Set(
    state.photos
      .filter(p=>matchesFilters(p, filters, ignore))
      .map(getter)
      .filter(v=>
        v !== null &&
        v !== undefined &&
        v !== ''
      )
  )];

  return sorter
    ? values.sort(sorter)
    : values.sort((a,b)=>String(a).localeCompare(String(b)));
}

function refreshFacetOptions(initial=false){

  const before = currentFilters();

  const members = availableValues(
    'member',
    p=>p.member,
    (a,b)=>a.localeCompare(b)
  );

  const years = availableValues(
    'year',
    p=>p.competitionYear,
    (a,b)=>b-a
  );

  const months = availableValues(
    'month',
    p=>p.competitionMonth,
    (a,b)=>monthOrder.indexOf(a)-monthOrder.indexOf(b)
  );

  const subjects = availableValues(
    'subject',
    p=>subjectFor(p),
    (a,b)=>a.localeCompare(b)
  );

  setSelectOptions(
    memberSelect,
    members,
    'All members',
    before.member
  );

  setSelectOptions(
    yearSelect,
    years,
    'All years',
    before.year
  );

  setSelectOptions(
    monthSelect,
    months,
    'All months',
    before.month
  );

  setSelectOptions(
    subjectSelect,
    subjects,
    'All set subjects',
    before.subject
  );

  if(!initial){

    const after = currentFilters();

    if(JSON.stringify(before) !== JSON.stringify(after)){
      refreshFacetOptions(true);
    }
  }
}

function facetChanged(){

  state.currentPage = 1;

  refreshFacetOptions();
  renderMembers();
}

function updateHash(){

  const params = new URLSearchParams();

  if(memberSelect.value){
    params.set('member',memberSelect.value);
  }

  if(yearSelect.value){
    params.set('year',yearSelect.value);
  }

  if(monthSelect.value){
    params.set('month',monthSelect.value);
  }

  if(subjectSelect.value){
    params.set('subject',subjectSelect.value);
  }

  history.replaceState(
    null,
    '',
    params.toString()
      ? `#${params}`
      : location.pathname + location.search
  );
}

/* =====================================================
   MEMBER GALLERIES - DISPLAY
   ===================================================== */

function renderMembers(){

  const filters = currentFilters();

  let shown = state.photos.filter(
    p=>matchesFilters(p, filters)
  );

  shown.sort((a,b)=>{

    const year =
      (b.competitionYear||0) -
      (a.competitionYear||0);

    if(year) return year;

    const month =
      monthOrder.indexOf(b.competitionMonth) -
      monthOrder.indexOf(a.competitionMonth);

    if(month) return month;

    return String(a.title||'')
      .localeCompare(String(b.title||''));
  });

  state.visible = shown;

  $('galleryTitle').textContent =
    memberSelect.value || 'All members';

  const active = [];

  if(yearSelect.value){
    active.push(yearSelect.value);
  }

  if(monthSelect.value){
    active.push(monthSelect.value);
  }

  if(subjectSelect.value){
    active.push(`Set subject: ${subjectSelect.value}`);
  }

  if(resultSelect.value){
    active.push(
      resultSelect.options[resultSelect.selectedIndex]?.text ||
      resultSelect.value
    );
  }

  const hasActiveFilter =
    memberSelect.value ||
    yearSelect.value ||
    monthSelect.value ||
    subjectSelect.value ||
    resultSelect.value;

  $('gallerySummary').textContent = hasActiveFilter
    ? `${shown.length.toLocaleString()} image${shown.length===1?'':'s'}` +
      (active.length ? ` · ${active.join(' · ')}` : '')
    : '';

  const totalPages = Math.max(
    1,
    Math.ceil(shown.length / state.pageSize)
  );

  if(state.currentPage > totalPages){
    state.currentPage = totalPages;
  }

  const start =
    (state.currentPage - 1) * state.pageSize;

  const end = Math.min(
    start + state.pageSize,
    shown.length
  );

  gallery.innerHTML = shown
    .slice(start, end)
    .map((p,i)=>card(p,start+i,'members'))
    .join('');

  const showPager = shown.length > state.pageSize;

  $('pagination').hidden = !showPager;

  $('pagePrev').disabled =
    state.currentPage <= 1;

  $('pageNext').disabled =
    state.currentPage >= totalPages;

  $('pageStatus').textContent = shown.length
    ? `Showing ${start + 1}–${end} of ${shown.length.toLocaleString()} · Page ${state.currentPage} of ${totalPages}`
    : '';

  $('emptyState').hidden = shown.length !== 0;

  updateHash();
}

/* =====================================================
   IMAGE OF THE YEAR - INDEPENDENT YEAR SELECTOR

   Uses only IOTY competition years.
   Does not interact with Member Galleries filters.
   Most recent year is selected automatically.
   ===================================================== */

function setupIotyYearFilter(){

  const years = [...new Set(
    state.ioty
      .map(p=>Number(p.competitionYear))
      .filter(y=>Number.isInteger(y) && y>0)
  )].sort((a,b)=>b-a);

  const field = document.createElement('label');

  field.className = 'field';

  field.style.cssText =
    'display:block;' +
    'width:100%;' +
    'max-width:250px;' +
    'margin:0 0 18px;';

  field.innerHTML = `
    <span>Competition year</span>
    <select
      id="iotyYearSelect"
      aria-label="Image of the Year competition year">
    </select>
  `;

  iotyGallery.before(field);

  const select = $('iotyYearSelect');

  select.innerHTML = years
    .map(y=>`<option value="${y}">${y}</option>`)
    .join('')
    + '<option value="">All years</option>';

  // Default to the latest available competition year.
  select.value = years.length
    ? String(years[0])
    : '';

  select.addEventListener('change',renderIoty);
}

/* =====================================================
   IMAGE OF THE YEAR - DISPLAY

   Sort order:
   1. Year, newest to oldest
   2. Competition section
   3. Award placing
   ===================================================== */

function renderIoty(){

  const selectedYear = $('iotyYearSelect').value;

  const rank = {
    '1st Place':1,
    '2nd Place':2,
    '3rd Place':3
  };

  state.iotyVisible = state.ioty

    .filter(p=>
      !selectedYear ||
      String(p.competitionYear) === selectedYear
    )

    .sort((a,b)=>{

      const year =
        (Number(b.competitionYear)||0) -
        (Number(a.competitionYear)||0);

      if(year) return year;

      const section = String(a.section||'')
        .localeCompare(String(b.section||''));

      if(section) return section;

      return (
        (rank[a.result]||99) -
        (rank[b.result]||99)
      );
    });

  iotyGallery.innerHTML = state.iotyVisible
    .map((photo,index)=>card(photo,index,'ioty'))
    .join('');
}

/* =====================================================
   TAB NAVIGATION
   ===================================================== */

function switchTab(mode){

  state.mode = mode;

  const members = mode === 'members';

  $('membersSection').hidden = !members;
  $('iotySection').hidden = members;

  $('membersTab').classList.toggle(
    'active',
    members
  );

  $('iotyTab').classList.toggle(
    'active',
    !members
  );
}

/* =====================================================
   ENLARGED IMAGE VIEWER

   Member Galleries and IOTY use independent image lists.
   IOTY navigation follows the selected year and order.
   ===================================================== */

function openLightbox(index,target,anchor=null){

  const list = target === 'ioty'
    ? state.iotyVisible
    : state.visible;

  if(!list.length) return;

  state.mode = target;

  state.lightboxIndex =
    (Number(index)+list.length)%list.length;

  const p = list[state.lightboxIndex];

  $('lightboxImage').src =
    p.largeImage ||
    p.image.replace('-small.','-large.');

  $('lightboxImage').alt =
    `${displayTitle(p.title)} by ${p.member}`;

  $('lightboxTitle').textContent =
    displayTitle(p.title);

  $('lightboxMeta').textContent =
    `${p.member} · ${p.competition} · ${p.section} · ${p.result}`;

  const lightbox = $('lightbox');

  const documentHeight = Math.max(
    document.documentElement.scrollHeight,
    document.body.scrollHeight
  );

  // Open first so its rendered height can be measured.
  lightbox.style.top = embeddedMode ? '0px' : '';

  lightbox.classList.add('open');

  lightbox.setAttribute(
    'aria-hidden',
    'false'
  );

  if(embeddedMode && anchor){

    const rect = anchor.getBoundingClientRect();

    const desiredTop = Math.max(
      0,
      rect.top + window.scrollY - 8
    );

    // Keep the viewer inside the Zenfolio iframe.
    const lightboxHeight =
      lightbox.getBoundingClientRect().height || 720;

    const maxTop = Math.max(
      0,
      documentHeight - lightboxHeight - 8
    );

    const top = Math.min(
      desiredTop,
      maxTop
    );

    lightbox.style.top = `${top}px`;
  }

  if(!embeddedMode){
    document.body.style.overflow='hidden';
  }
}

function moveLightbox(delta){

  openLightbox(
    state.lightboxIndex + delta,
    state.mode
  );
}

function closeLightbox(){

  $('lightbox').classList.remove('open');

  $('lightbox').setAttribute(
    'aria-hidden',
    'true'
  );

  $('lightboxImage').src = '';
  $('lightbox').style.top = '';

  document.body.style.overflow = '';
}

function galleryActivate(e){

  const box = e.target.closest('.imgbox');

  if(!box) return;

  if(
    e.type === 'keydown' &&
    !['Enter',' '].includes(e.key)
  ) return;

  if(e.type === 'keydown'){
    e.preventDefault();
  }

  openLightbox(
    box.dataset.index,
    box.dataset.target,
    box
  );
}

/* =====================================================
   MOBILE MEMBER GALLERY FILTERS
   ===================================================== */

function setupMobileFilters(){

  const toggle = $('filterToggle');
  const filters = $('galleryFilters');

  if(!toggle || !filters) return;

  if(!isMobileStandalone){

    toggle.closest('.mobile-filter-bar').hidden = true;

    return;
  }

  filters.classList.add('mobile-collapsed');

  toggle.addEventListener('click',()=>{

    const opening = filters.classList.contains(
      'mobile-collapsed'
    );

    filters.classList.toggle(
      'mobile-collapsed',
      !opening
    );

    toggle.setAttribute(
      'aria-expanded',
      opening ? 'true' : 'false'
    );

    toggle.textContent = opening
      ? 'Hide filters'
      : 'Filter photographs';
  });
}

/* =====================================================
   LOAD GALLERY DATA
   ===================================================== */

async function init(){

  setupMobileFilters();

  try{

    const [photosRes,iotyRes] = await Promise.all([
      fetch('data/photos.json',{cache:'no-store'}),
      fetch('data/ioty.json',{cache:'no-store'})
    ]);

    if(!photosRes.ok || !iotyRes.ok){
      throw new Error(
        'Gallery data could not be loaded.'
      );
    }

    state.photos = await photosRes.json();
    state.ioty = await iotyRes.json();

    // Initialise Member Galleries independently.
    populateFilters();
    renderMembers();

    // Initialise the independent IOTY year selector.
    setupIotyYearFilter();
    renderIoty();

  }catch(err){

    gallery.innerHTML =
      `<div class="empty">
        Unable to load gallery data.
        ${esc(err.message)}
      </div>`;

    console.error(err);
  }
}

/* =====================================================
   MEMBER GALLERIES - EVENT HANDLERS
   ===================================================== */

memberSelect.addEventListener(
  'change',
  facetChanged
);

yearSelect.addEventListener(
  'change',
  facetChanged
);

monthSelect.addEventListener(
  'change',
  facetChanged
);

subjectSelect.addEventListener(
  'change',
  facetChanged
);

resultSelect.addEventListener(
  'change',
  facetChanged
);

$('clearFilters').addEventListener('click',()=>{

  memberSelect.value = '';
  yearSelect.value = '';
  monthSelect.value = '';
  subjectSelect.value = '';
  resultSelect.value = '';

  state.currentPage = 1;

  refreshFacetOptions();
  renderMembers();

  // Clearing Member Galleries does not reset IOTY.
  if(isMobileStandalone){

    const filters = $('galleryFilters');
    const toggle = $('filterToggle');

    filters.classList.add('mobile-collapsed');

    toggle.setAttribute(
      'aria-expanded',
      'false'
    );

    toggle.textContent = 'Filter photographs';
  }
});

/* =====================================================
   MEMBER GALLERIES - PAGINATION
   ===================================================== */

$('pagePrev').addEventListener('click',()=>{

  if(state.currentPage <= 1) return;

  state.currentPage--;

  renderMembers();

  document.getElementById(
    'membersSection'
  ).scrollIntoView({
    behavior:'smooth',
    block:'start'
  });
});

$('pageNext').addEventListener('click',()=>{

  const totalPages = Math.max(
    1,
    Math.ceil(state.visible.length / state.pageSize)
  );

  if(state.currentPage >= totalPages) return;

  state.currentPage++;

  renderMembers();

  document.getElementById(
    'membersSection'
  ).scrollIntoView({
    behavior:'smooth',
    block:'start'
  });
});

/* =====================================================
   TAB AND LIGHTBOX EVENT HANDLERS
   ===================================================== */

$('membersTab').addEventListener(
  'click',
  ()=>switchTab('members')
);

$('iotyTab').addEventListener(
  'click',
  ()=>switchTab('ioty')
);

gallery.addEventListener(
  'click',
  galleryActivate
);

gallery.addEventListener(
  'keydown',
  galleryActivate
);

iotyGallery.addEventListener(
  'click',
  galleryActivate
);

iotyGallery.addEventListener(
  'keydown',
  galleryActivate
);

$('lightboxClose').addEventListener(
  'click',
  closeLightbox
);

$('lightboxPrev').addEventListener(
  'click',
  ()=>moveLightbox(-1)
);

$('lightboxNext').addEventListener(
  'click',
  ()=>moveLightbox(1)
);

$('lightbox').addEventListener('click',e=>{

  if(e.target === $('lightbox')){
    closeLightbox();
  }
});

document.addEventListener('keydown',e=>{

  if(!$('lightbox').classList.contains('open')){
    return;
  }

  if(e.key === 'Escape'){
    closeLightbox();
  }

  if(e.key === 'ArrowLeft'){
    moveLightbox(-1);
  }

  if(e.key === 'ArrowRight'){
    moveLightbox(1);
  }
});

/* =====================================================
   START APPLICATION
   ===================================================== */

init();
