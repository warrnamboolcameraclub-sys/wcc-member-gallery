
/************************************************************
 WARRNAMBOOL CAMERA CLUB
 Member Photography Gallery

 Includes:
 - Independent Member Galleries
 - Independent Image of the Year year selection
 - Annual Club Awards from Google Sheets via GitHub
 - Automatic newest-to-oldest year ordering
 - Enlarged image viewer
 - Desktop, mobile and Zenfolio embedded layouts
************************************************************/

const state = {
  photos: [],
  ioty: [],
  iotyVisible: [],
  annualAwards: [],
  visible: [],
  currentPage: 1,
  pageSize: (
    window.matchMedia('(max-width: 768px)').matches &&
    new URLSearchParams(location.search).get('embed') !== '1'
  ) ? 12 : 25,
  lightboxIndex: 0,
  mode: 'members'
};

const embeddedMode =
  new URLSearchParams(location.search).get('embed') === '1';

if(embeddedMode){
  document.body.classList.add('embed-mode');
}

const isMobileStandalone =
  window.matchMedia('(max-width: 768px)').matches &&
  !embeddedMode;

const $ = id => document.getElementById(id);

const gallery = $('gallery');
const iotyGallery = $('iotyGallery');

const memberSelect = $('memberSelect');
const yearSelect = $('yearSelect');
const monthSelect = $('monthSelect');
const subjectSelect = $('subjectSelect');
const resultSelect = $('resultSelect');


/************************************************************
 GENERAL HELPERS
************************************************************/

function esc(value=''){

  return String(value ?? '').replace(/[&<>"']/g, c => ({
    '&':'&amp;',
    '<':'&lt;',
    '>':'&gt;',
    '"':'&quot;',
    "'":'&#39;'
  })[c]);
}

function displayTitle(value=''){

  let title = String(value).trim();

  // Remove competition/member filename prefixes.

  title = title.replace(
    /^(?:[SO][\s_-]*)?\d{3}(?:[\s_-]+|$)/i,
    ''
  );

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

const awardRank = {
  '1st Place':1,
  '2nd Place':2,
  '3rd Place':3
};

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


/************************************************************
 STANDARD PHOTOGRAPH CARD
************************************************************/

function card(photo,index,target='members'){

  const award = isAward(photo.result);

  return `
    <article class="card">

      <div
        class="imgbox"
        data-index="${index}"
        data-target="${target}"
        tabindex="0"
        role="button"
        aria-label="Enlarge ${esc(displayTitle(photo.title))}">

        <img
          src="${esc(photo.image)}"
          alt="${esc(displayTitle(photo.title))} by ${esc(photo.member)}"
          loading="lazy">

        <span class="zoom-hint">
          Click to enlarge
        </span>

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

          ${
            subjectFor(photo)
              ? ` · Set subject: ${esc(subjectFor(photo))}`
              : ''
          }

          <br>${esc(photo.section)}

        </div>

        <span class="result ${award ? 'award' : ''}">
          ${esc(photo.result)}
        </span>

      </div>

    </article>
  `;
}


/************************************************************
 MEMBER GALLERIES - FILTER INITIALISATION
************************************************************/

function populateFilters(){

  const params = new URLSearchParams(
    location.hash.replace(/^#/,'')
  );

  memberSelect.dataset.pending =
    params.get('member') || '';

  yearSelect.dataset.pending =
    params.get('year') || '';

  monthSelect.dataset.pending =
    params.get('month') || '';

  subjectSelect.dataset.pending =
    params.get('subject') || '';

  refreshFacetOptions(true);
}

function currentFilters(){

  return {
    member:
      memberSelect.value ||
      memberSelect.dataset.pending || '',

    year:
      yearSelect.value ||
      yearSelect.dataset.pending || '',

    month:
      monthSelect.value ||
      monthSelect.dataset.pending || '',

    subject:
      subjectSelect.value ||
      subjectSelect.dataset.pending || '',

    result:
      resultSelect.value || ''
  };
}


/************************************************************
 MEMBER GALLERIES - FILTER MATCHING
************************************************************/

function matchesFilters(photo,filters,ignore=''){

  if(
    ignore !== 'member' &&
    filters.member &&
    photo.member !== filters.member
  ) return false;

  if(
    ignore !== 'year' &&
    filters.year &&
    String(photo.competitionYear) !==
      String(filters.year)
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


/************************************************************
 MEMBER GALLERIES - DROPDOWN OPTIONS
************************************************************/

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

function availableValues(ignore,getter,sorter){

  const filters = currentFilters();

  const values = [...new Set(
    state.photos

      .filter(
        p=>matchesFilters(p,filters,ignore)
      )

      .map(getter)

      .filter(
        v=>
          v !== null &&
          v !== undefined &&
          v !== ''
      )
  )];

  return sorter

    ? values.sort(sorter)

    : values.sort(
        (a,b)=>String(a).localeCompare(String(b))
      );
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
    (a,b)=>
      monthOrder.indexOf(a) -
      monthOrder.indexOf(b)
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

    if(
      JSON.stringify(before) !==
      JSON.stringify(after)
    ){

      refreshFacetOptions(true);
    }
  }
}

function facetChanged(){

  state.currentPage = 1;

  refreshFacetOptions();

  renderMembers();
}


/************************************************************
 MEMBER GALLERIES - URL FILTER LINKS

 Does not change IOTY year selection.
************************************************************/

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


/************************************************************
 MEMBER GALLERIES - DISPLAY
************************************************************/

function renderMembers(){

  const filters = currentFilters();

  const shown = state.photos.filter(
    p=>matchesFilters(p,filters)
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

    .slice(start,end)

    .map(
      (photo,index)=>
        card(photo,start+index,'members')
    )

    .join('');

  const showPager =
    shown.length > state.pageSize;

  $('pagination').hidden = !showPager;

  $('pagePrev').disabled =
    state.currentPage <= 1;

  $('pageNext').disabled =
    state.currentPage >= totalPages;

  $('pageStatus').textContent = shown.length

    ? `Showing ${start+1}–${end} of ${shown.length.toLocaleString()} · Page ${state.currentPage} of ${totalPages}`

    : '';

  $('emptyState').hidden =
    shown.length !== 0;

  updateHash();
}


/************************************************************
 ANNUAL CLUB AWARDS - LOAD APPROVED DATA

 The Google Sheet is maintained by the committee.

 GitHub retrieves the approved awards and publishes them
 to data/annual_awards.json.

 Failure to load annual awards does not prevent the
 normal Member Galleries or IOTY results from loading.
************************************************************/

async function loadAnnualAwards(){

  try{

    const response = await fetch(
      'data/annual_awards.json',
      {cache:'no-store'}
    );

    if(!response.ok){

      throw new Error(
        'Annual awards data is unavailable.'
      );
    }

    const data = await response.json();

    if(
      data.ok !== true ||
      data.schemaVersion !== 1 ||
      !Array.isArray(data.awards)
    ){

      throw new Error(
        'Invalid annual awards data.'
      );
    }

    const seen = new Set();

    state.annualAwards = data.awards.filter(award=>{

      if(!award || typeof award !== 'object'){
        return false;
      }

      if(
        !Number.isInteger(Number(award.year)) ||
        Number(award.year) < 1800 ||
        Number(award.year) > 9999
      ){
        return false;
      }

      if(
        !award.awardId ||
        !award.awardName ||
        !award.photographer
      ){
        return false;
      }

      if(![
        'Any IOTY image',
        'Monochrome IOTY image',
        'Photographer'
      ].includes(award.awardType)){
        return false;
      }

      const key =
        Number(award.year) + '|' + award.awardId;

      if(seen.has(key)){
        return false;
      }

      seen.add(key);

      return true;
    });

  }catch(error){

    state.annualAwards = [];

    console.warn(
      'Annual awards could not be loaded:',
      error
    );
  }
}


/************************************************************
 ANNUAL CLUB AWARDS - STYLING

 Styles are included here so no additional changes
 to index.html or styles.css are required.
************************************************************/

function setupAnnualAwardsStyles(){

  if($('annualAwardsStyles')) return;

  const style = document.createElement('style');

  style.id = 'annualAwardsStyles';

  style.textContent = `

    #iotyGallery{
      display:block;
    }

    .ioty-year-group{
      margin:0 0 42px;
    }

    .annual-awards-heading{
      color:#e4c77b;
      font-size:26px;
      font-weight:700;
      margin:20px 0 18px;
      letter-spacing:-.02em;
    }

    .annual-awards-grid{
      display:grid;
      grid-template-columns:repeat(2,minmax(0,1fr));
      gap:18px;
      margin-bottom:34px;
    }

    .award-portfolio{
      color:#e8cc85;
      display:inline-block;
      padding:12px 0;
      text-decoration:underline;
    }

    .annual-award-card{
      min-width:0;
      border:1px solid #8c7542;
      background:linear-gradient(
        150deg,
        #1e1d17,
        #111820 55%
      );
      border-radius:6px;
      overflow:hidden;
    }

    .annual-award-featured{
      grid-column:1 / -1;
      border-color:#b69b53;
    }

    .annual-award-header{
      padding:20px;
      border-bottom:1px solid #625431;
    }

    .annual-award-label{
      color:#e8cc85;
      font-size:10px;
      font-weight:700;
      letter-spacing:.15em;
      text-transform:uppercase;
      margin-bottom:9px;
    }

    .annual-award-name{
      color:#f2dda7;
      font-size:21px;
      font-weight:700;
      line-height:1.35;
      margin:0 0 8px;
      overflow-wrap:anywhere;
    }

    .annual-award-featured .annual-award-name{
      font-size:26px;
    }

    .annual-award-description{
      color:#aebbc5;
      font-size:13px;
      line-height:1.5;
      margin:0;
    }

    .annual-award-card .imgbox{
      height:320px;
      background:#050708;
    }

    .annual-award-featured .imgbox{
      height:460px;
    }

    .annual-award-card .imgbox img{
      max-width:100%;
      max-height:100%;
      width:auto;
      height:auto;
      object-fit:contain;
      display:block;
    }

    .annual-award-body{
      padding:20px;
    }

    .annual-award-image-title{
      color:#f4f7f9;
      font-size:23px;
      font-weight:700;
      margin-bottom:8px;
      overflow-wrap:anywhere;
    }

    .annual-award-photographer{
      font-size:18px;
      color:#e8cc85;
      font-weight:700;
      overflow-wrap:anywhere;
    }

    .annual-award-section{
      color:#a8b4bd;
      font-size:12px;
      margin-top:10px;
    }

    .annual-award-text-only{
      min-height:240px;
      padding:38px 20px;
      display:flex;
      flex-direction:column;
      justify-content:center;
      align-items:center;
      text-align:center;
    }

    .annual-award-text-only svg{
      width:72px;
      height:72px;
      color:#d4af37;
      margin-bottom:24px;
    }

    .annual-award-text-only
    .annual-award-photographer{
      font-size:27px;
    }

    .annual-award-note{
      color:#a8b4bd;
      padding:22px 20px;
      font-size:13px;
    }

    .ioty-results-heading{
      color:#f4f7f9;
      font-size:24px;
      font-weight:700;
      padding-top:22px;
      margin-bottom:18px;
      border-top:1px solid #394651;
    }

    .ioty-year-group + .ioty-year-group{
      padding-top:20px;
      border-top:2px solid #4d5963;
    }

    .ioty-empty{
      padding:30px 16px;
      border:1px dashed #354754;
      color:#a8b4bd;
      text-align:center;
      margin-bottom:20px;
    }

    @media(max-width:768px){

      .annual-awards-grid{
        grid-template-columns:1fr;
        gap:16px;
      }

      .annual-award-featured{
        grid-column:auto;
      }

      .annual-award-header{
        padding:16px;
      }

      .annual-award-name,
      .annual-award-featured .annual-award-name{
        font-size:19px;
      }

      .annual-award-card .imgbox,
      .annual-award-featured .imgbox{
        height:auto;
        min-height:0;
      }

      .annual-award-card .imgbox img{
        width:100%;
        height:auto;
        max-height:65vh;
        object-fit:contain;
      }

      .annual-award-image-title{
        font-size:20px;
      }

      .annual-award-body{
        padding:16px;
      }

      .annual-awards-heading,
      .ioty-results-heading{
        font-size:22px;
      }

      .annual-award-text-only{
        min-height:180px;
        padding:28px 16px;
      }

      .annual-award-text-only
      .annual-award-photographer{
        font-size:23px;
      }
    }
  `;

  document.head.appendChild(style);
}


/************************************************************
 AVAILABLE IOTY YEARS

 Includes years from both the automatically imported
 competition results and the annual awards register.

 Historical years containing only annual awards can
 therefore still be displayed.
************************************************************/

function availableIotyYears(){

  return [...new Set([

    ...state.ioty.map(
      photo=>Number(photo.competitionYear)
    ),

    ...state.annualAwards.map(
      award=>Number(award.year)
    )

  ].filter(
    year=>
      Number.isInteger(year) &&
      year >= 1800 &&
      year <= 9999
  ))].sort(
    (a,b)=>b-a
  );
}


/************************************************************
 INDEPENDENT IMAGE OF THE YEAR YEAR SELECTOR

 Completely separate from the Member Galleries
 year selector.

 Defaults to the latest available competition year.
************************************************************/

function setupIotyYearFilter(){

  setupAnnualAwardsStyles();

  const years = availableIotyYears();

  let select = $('iotyYearSelect');

  if(!select){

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

    select = $('iotyYearSelect');

    select.addEventListener(
      'change',
      renderIoty
    );

    select.innerHTML = years

      .map(
        year=>`<option value="${year}">${year}</option>`
      )

      .join('')

      + '<option value="">All years</option>';

    select.value = years.length

      ? String(years[0])

      : '';

  }else{

    const previousYear = select.value;

    select.innerHTML = years

      .map(
        year=>`<option value="${year}">${year}</option>`
      )

      .join('')

      + '<option value="">All years</option>';

    if(
      previousYear === '' ||
      years.map(String).includes(previousYear)
    ){

      select.value = previousYear;

    }else{

      select.value = years.length

        ? String(years[0])

        : '';
    }
  }
}


/************************************************************
 TROPHY ICON

 Used for photographer-based awards that do not
 require an individual winning photograph.
************************************************************/

function annualAwardTrophy(){

  return `
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.4"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true">

      <path d="M8 21h8"/>
      <path d="M12 17v4"/>
      <path d="M7 4h10v6a5 5 0 0 1-10 0z"/>
      <path d="M7 6H4v2a4 4 0 0 0 4 4"/>
      <path d="M17 6h3v2a4 4 0 0 1-4 4"/>

    </svg>
  `;
}


/************************************************************
 ANNUAL CLUB AWARD CARD

 Award names and descriptions are supplied by the
 Award Definitions worksheet in Google Sheets.

 No specific award names are hardcoded.
************************************************************/

const photographerPortfolios = [
  {
    year: 2025,
    photographer: 'Lyn McConnell',
    url: 'https://warrnamboolcameraclub-sys.github.io/photographer-of-the-year/2025/',
    label: 'Take a look at Lyn’s work for 2025'
  },
  {
    year: 2026,
    photographer: 'Phillip Morris',
    url: 'https://warrnamboolcameraclub-sys.github.io/photographer-of-the-year/2026/',
    label: 'Take a look at Phil’s work for 2026'
  }
];

function annualAwardCard(award){

  const featured =
    Number(award.displayOrder) === 1;

  const cardClass =
    'annual-award-card' +

    (
      featured
        ? ' annual-award-featured'
        : ''
    );

  const header = `

    <div class="annual-award-header">

      <div class="annual-award-label">
        Annual Club Award
      </div>

      <h3 class="annual-award-name">
        ${esc(award.awardName)}
      </h3>

      ${
        award.description

          ? `
            <p class="annual-award-description">
              ${esc(award.description)}
            </p>
          `

          : ''
      }

    </div>
  `;

  /**********************************************************
   PHOTOGRAPHER-BASED AWARDS
  **********************************************************/

  if(award.awardType === 'Photographer'){
    const portfolio = award.awardId === 'POTY' && photographerPortfolios.find(
      entry => entry.year === Number(award.year) && entry.photographer === award.photographer
    );

    return `
      <article class="${cardClass}">

        ${header}

        <div class="annual-award-text-only">

          ${annualAwardTrophy()}

          <div class="annual-award-photographer">
            ${esc(award.photographer)}
          </div>
          ${portfolio ? `<a class="award-portfolio" href="${esc(portfolio.url)}">${esc(portfolio.label)}</a>` : ''}

        </div>

      </article>
    `;
  }

  /**********************************************************
   IMAGE-BASED AWARDS

   Match the winning photograph against the existing
   IOTY competition images.

   Reuses the existing lightbox and zoom functionality.
  **********************************************************/

  const index = state.iotyVisible.findIndex(
    photo=>

      Number(photo.competitionYear) ===
        Number(award.year)

      &&

      String(photo.largeImage || photo.image) ===
        String(award.imageReference)
  );

  const photo = index >= 0

    ? state.iotyVisible[index]

    : null;

  const imageHtml = photo

    ? `
      <div
        class="imgbox"
        data-index="${index}"
        data-target="ioty"
        tabindex="0"
        role="button"
        aria-label="Enlarge ${esc(award.imageTitle)}">

        <img
          src="${esc(photo.largeImage || photo.image)}"
          alt="${esc(award.imageTitle)} by ${esc(award.photographer)}"
          loading="lazy">

        <span class="zoom-hint">
          Click to enlarge
        </span>

      </div>
    `

    : `
      <div class="annual-award-note">
        Winning photograph is currently unavailable.
      </div>
    `;

  return `

    <article class="${cardClass}">

      ${header}

      ${imageHtml}

      <div class="annual-award-body">

        <div class="annual-award-image-title">
          ${esc(award.imageTitle)}
        </div>

        <div class="annual-award-photographer">
          ${esc(award.photographer)}
        </div>

        ${
          award.section

            ? `
              <div class="annual-award-section">
                ${esc(award.section)}
              </div>
            `

            : ''
        }

      </div>

    </article>
  `;
}


/************************************************************
 RENDER ANNUAL CLUB AWARDS FOR ONE YEAR

 Only approved awards supplied by the publication feed
 are displayed.

 Newly introduced awards are automatically supported.
 Retired awards remain visible in their historical years.
************************************************************/

function renderAnnualAwards(year){

  const awards = state.annualAwards

    .filter(
      award=>Number(award.year) === Number(year)
    )

    .sort(
      (a,b)=>

        Number(a.displayOrder) -
        Number(b.displayOrder)

        ||

        String(a.awardId).localeCompare(
          String(b.awardId)
        )
    );

  if(!awards.length){

    return '';
  }

  return `

    <h2 class="annual-awards-heading">
      ${year} Annual Club Awards
    </h2>

    <div class="annual-awards-grid">

      ${awards.map(annualAwardCard).join('')}

    </div>
  `;
}


/************************************************************
 IMAGE OF THE YEAR - DISPLAY

 Each selected year displays:

 1. Annual Club Awards
 2. IOTY competition category results

 All years are displayed newest to oldest.

 Within each year, competition results are sorted
 by section and award placing.
************************************************************/

function renderIoty(){

  const select = $('iotyYearSelect');

  if(!select) return;

  const selectedYear = select.value;

  state.iotyVisible = state.ioty

    .filter(
      photo=>

        !selectedYear

        ||

        String(photo.competitionYear) ===
          selectedYear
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

        (awardRank[a.result]||99) -

        (awardRank[b.result]||99)
      );
    });

  const years = selectedYear

    ? [Number(selectedYear)]

    : availableIotyYears();

  if(!years.length){

    iotyGallery.innerHTML = `
      <div class="ioty-empty">
        No Image of the Year results are currently available.
      </div>
    `;

    return;
  }

  iotyGallery.innerHTML = years

    .map(year=>{

      const photos = state.iotyVisible

        .map(
          (photo,index)=>({photo,index})
        )

        .filter(
          item=>
            Number(item.photo.competitionYear) === year
        );

      const annualHtml =
        renderAnnualAwards(year);

      const resultsHtml = photos.length

        ? `

          <h2 class="ioty-results-heading">
            ${year} Competition Results
          </h2>

          <div class="gallery">

            ${photos.map(
              item=>card(
                item.photo,
                item.index,
                'ioty'
              )
            ).join('')}

          </div>
        `

        : '';

      if(!annualHtml && !resultsHtml){

        return '';
      }

      return `

        <section class="ioty-year-group">

          ${annualHtml}

          ${resultsHtml}

        </section>
      `;
    })

    .join('');
}


/************************************************************
 TAB NAVIGATION

 Member Galleries and IOTY maintain completely
 independent filter selections.
************************************************************/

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


/************************************************************
 ENLARGED IMAGE VIEWER

 Member Galleries and IOTY use separate image lists.

 Annual award photographs link to the corresponding
 IOTY photograph in the existing image viewer.
************************************************************/

function openLightbox(index,target,anchor=null){

  const list = target === 'ioty'

    ? state.iotyVisible

    : state.visible;

  if(!list.length) return;

  state.mode = target;

  const numericIndex = Number(index);

  if(!Number.isInteger(numericIndex)){
    return;
  }

  state.lightboxIndex =

    (
      (numericIndex % list.length) +
      list.length
    ) % list.length;

  const photo = list[state.lightboxIndex];

  $('lightboxImage').src =

    photo.largeImage ||

    photo.image.replace('-small.','-large.');

  $('lightboxImage').alt =

    `${displayTitle(photo.title)} by ${photo.member}`;

  $('lightboxTitle').textContent =

    displayTitle(photo.title);

  $('lightboxMeta').textContent =

    `${photo.member} · ${photo.competition} · ${photo.section} · ${photo.result}`;

  const lightbox = $('lightbox');

  const wasOpen =
    lightbox.classList.contains('open');

  const documentHeight = Math.max(

    document.documentElement.scrollHeight,

    document.body.scrollHeight
  );

  // Preserve the existing embedded lightbox position
  // when navigating between photographs.

  if(!wasOpen || anchor){

    lightbox.style.top =
      embeddedMode ? '0px' : '';
  }

  lightbox.classList.add('open');

  lightbox.setAttribute(
    'aria-hidden',
    'false'
  );

  if(embeddedMode && anchor){

    const rect =
      anchor.getBoundingClientRect();

    const desiredTop = Math.max(

      0,

      rect.top + window.scrollY - 8
    );

    const lightboxHeight =

      lightbox.getBoundingClientRect().height ||

      720;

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

    document.body.style.overflow = 'hidden';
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


/************************************************************
 MOBILE MEMBER GALLERY FILTERS
************************************************************/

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


/************************************************************
 LOAD GALLERY DATA

 The annual awards feed is optional. If it is not yet
 available, the competition galleries continue to work.
************************************************************/

async function init(){

  setupMobileFilters();

  // Load annual awards independently.

  const annualAwardsRequest =
    loadAnnualAwards();

  try{

    const [photosRes,iotyRes] = await Promise.all([

      fetch(
        'data/photos.json',
        {cache:'no-store'}
      ),

      fetch(
        'data/ioty.json',
        {cache:'no-store'}
      )
    ]);

    if(!photosRes.ok || !iotyRes.ok){

      throw new Error(
        'Gallery data could not be loaded.'
      );
    }

    state.photos = await photosRes.json();

    state.ioty = await iotyRes.json();

    if(
      !Array.isArray(state.photos) ||
      !Array.isArray(state.ioty)
    ){

      throw new Error(
        'Invalid competition gallery data.'
      );
    }

    // Initialise Member Galleries without waiting
    // for the annual awards feed.

    populateFilters();

    renderMembers();

    // Wait for annual awards before constructing
    // the independent IOTY year selector.

    await annualAwardsRequest;

    setupIotyYearFilter();

    renderIoty();

  }catch(error){

    gallery.innerHTML = `

      <div class="empty">
        Unable to load gallery data.
        ${esc(error.message)}
      </div>
    `;

    console.error(error);
  }
}


/************************************************************
 MEMBER GALLERIES - FILTER EVENTS
************************************************************/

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


/************************************************************
 CLEAR MEMBER GALLERIES FILTERS

 Does not affect the IOTY year selection.
************************************************************/

$('clearFilters').addEventListener('click',()=>{

  memberSelect.value = '';

  yearSelect.value = '';

  monthSelect.value = '';

  subjectSelect.value = '';

  resultSelect.value = '';

  state.currentPage = 1;

  refreshFacetOptions();

  renderMembers();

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


/************************************************************
 MEMBER GALLERIES - PAGINATION
************************************************************/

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

    Math.ceil(
      state.visible.length / state.pageSize
    )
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


/************************************************************
 TAB EVENTS
************************************************************/

$('membersTab').addEventListener(

  'click',

  ()=>switchTab('members')
);

$('iotyTab').addEventListener(

  'click',

  ()=>switchTab('ioty')
);


/************************************************************
 IMAGE GALLERY EVENTS

 Event delegation also handles the annual award images
 inserted into the IOTY gallery.
************************************************************/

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


/************************************************************
 LIGHTBOX EVENTS
************************************************************/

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


/************************************************************
 START APPLICATION
************************************************************/

init();
