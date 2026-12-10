import { icon } from './icons.mjs';
import { launch as defaultLaunch, launchRoutes } from '../data/launch.mjs';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const link = (url, label) => `<a class="editorial-link" href="${esc(url)}">${esc(label)} ${icon('arrow', 16)}</a>`;

// ---------------------------------------------------------------------------------------------
// The First Three Rucks (free guide). Web, print and the plain-text log are generated from this record.
// Editorial status: publication candidate, awaiting owner editorial approval (see docs/launch/DECISIONS.md, D-G1).
// ---------------------------------------------------------------------------------------------
export const guide = Object.freeze({
  title: 'The First Three Rucks',
  lead: 'Use the pack you have, find a route you can repeat, and make a plan for the next walk.',
  description: 'Use the backpack you already have. Pick a short route, make the load sit comfortably, and work out what to change over your first three rucks.',
  intro: [
    'Rucking means walking with a loaded backpack. For your first outing, choose a walk familiar enough that you can pay attention to your pack, your pace and how you feel. If the empty pack or the route already feels demanding, use that walk as your starting point. You can add a little weight on another day.',
  ],
  steps: [
    {
      id: 'setup', title: 'Find a setup you’d use again',
      paragraphs: [
        'Choose a short, familiar route with an easy way home. Ten to twenty minutes is plenty for a first outing. An out-and-back lets you turn round whenever you like. Pick shoes you know and use a sound backpack that sits comfortably.',
        'Start with an empty pack or a small, manageable load. Carrying weight changes how you walk, so keep it modest while you find out how the pack behaves. Put heavier items close to your back and fill gaps with a folded layer so the load stays put when you turn or step down. Walk a little near home before setting off. If the pack shifts, digs in or changes how you walk, adjust it or take some weight out. Skip the extra load if the empty pack still feels awkward.',
        'Walk at a pace you can comfortably talk at. Turn back if discomfort is building or your footing changes. Stop if you have sharp pain, numbness or dizziness, or you feel unwell, and get appropriate help if symptoms are severe or persist.',
        'When you get home, write down the route, the time you spent walking, what you carried and one detail you noticed.',
      ],
    },
    {
      id: 'repeat', title: 'Repeat the walk',
      paragraphs: [
        'When you feel ready to go again, repeat the route with the same setup. You now have something to compare. Notice where the pack starts to move, where you slow down and how you feel later and the next day.',
        'If something bothered you last time, solve that first. For example, if the bottle rolled across your back on the downhill, secure it with a folded layer. Walk the same route and see if the change helped.',
      ],
    },
    {
      id: 'next', title: 'Choose what to do next',
      paragraphs: ['Pick one of these:'],
      options: [
        ['Repeat', 'if the walk fits your week and you want to get comfortable with it.'],
        ['Make it easier', 'if the pack, pace or route made the walk difficult to repeat.'],
        ['Change one thing', 'if both outings felt manageable and you recovered well. Add a short section to the route, try a modest change in load, or walk a little faster on the same route. Keep the other parts familiar so you can tell what the change did.'],
      ],
      after: 'Put the next walk on your calendar. Leave room to change it if conditions or how you feel change.',
    },
  ],
  log: {
    columns: ['Walk', 'Route and walking time', 'What I carried', 'One thing I noticed', 'Next time'],
    rows: [
      ['1', 'Park to footbridge and back, 18 minutes', 'Daypack and a water bottle', 'Bottle rolled on the way down', 'Secure the bottle'],
      ['2', 'Same route, 18 minutes', 'Same setup, bottle held in place', 'Pack stayed still and I felt fine the next day', 'Repeat on Thursday'],
      ['3', '', '', '', ''],
    ],
    note: 'Walks 1 and 2 are an example. Fill in your own from walk 1, or use walk 3 onwards.',
  },
  background: [
    { text: 'Knapik, J. J., Reynolds, K. L., & Harman, E. (2004). Soldier load carriage: Historical, physiological, biomechanical, and medical aspects. Military Medicine, 169(1), 45–56.', url: 'https://pubmed.ncbi.nlm.nih.gov/14964502/' },
    { text: 'Liew, B., Morris, S., & Netto, K. (2016). The effect of backpack carriage on the biomechanics of walking: A systematic review and preliminary meta-analysis. Journal of Applied Biomechanics, 32(6), 614–629.', url: 'https://pubmed.ncbi.nlm.nih.gov/27705050/' },
  ],
});

export const guideLogPath = '/downloads/first-three-rucks-log.txt';

// Plain-text log for people who prefer to copy it into a notebook or notes app.
export function guideLogText() {
  const blank = '______________________';
  const lines = [`${guide.title} · walk log`, '', guide.lead, ''];
  for (const step of guide.steps) lines.push(`- ${step.title}`);
  lines.push('');
  for (let walk = 1; walk <= 6; walk++) {
    lines.push(`Walk ${walk}`);
    for (const column of guide.log.columns.slice(1)) lines.push(`  ${column}: ${blank}`);
    lines.push('');
  }
  lines.push('Example from the guide:');
  for (const row of guide.log.rows.filter(r => r[1])) lines.push(`  Walk ${row[0]}: ${row.slice(1).join(' | ')}`);
  lines.push('', `Read the full guide: ${defaultLaunch.canonicalOrigin}${launchRoutes.guide}`, '');
  return lines.join('\n');
}

function guideLog() {
  const head = guide.log.columns.map(c => `<th scope="col">${esc(c)}</th>`).join('');
  const body = guide.log.rows.map(row => `<tr>${row.map((cell, i) => i === 0
    ? `<th scope="row" data-label="${esc(guide.log.columns[0])}">${esc(cell)}</th>`
    : `<td data-label="${esc(guide.log.columns[i])}">${cell ? esc(cell) : '<span class="log-blank"><span class="sr-only">blank</span></span>'}</td>`).join('')}</tr>`).join('');
  return `<section class="content-panel guide-log" aria-labelledby="guide-log-title"><h2 id="guide-log-title">Take this with you</h2><p>${esc(guide.log.note)}</p><div class="log-table-wrap"><table class="walk-log"><caption class="sr-only">Walk log with an example for walks 1 and 2</caption><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div><p class="guide-actions"><button type="button" id="print-guide" class="button button-primary" hidden>Print or save a copy</button> <a class="editorial-link" href="${guideLogPath}" download>Download the log as text ${icon('arrow', 16)}</a></p></section>`;
}

export function renderGuide(resolved = defaultLaunch) {
  const steps = guide.steps.map((step, i) => `<section class="content-panel guide-step" id="${step.id}"><h2><span class="step-number">${i + 1}.</span> ${esc(step.title)}</h2>${step.paragraphs.map(p => `<p>${esc(p)}</p>`).join('')}${step.options ? `<ul class="guide-options">${step.options.map(([label, text]) => `<li><strong>${esc(label)}</strong> ${esc(text)}</li>`).join('')}</ul>` : ''}${step.after ? `<p>${esc(step.after)}</p>` : ''}</section>`).join('');
  const newsletter = resolved.newsletter.visible ? `<p class="guide-newsletter">Want another idea for your next walk? ${link(launchRoutes.newsletter, `Get ${resolved.newsletter.name}`)}</p>` : '';
  const background = `<section class="guide-background" aria-labelledby="guide-background-title"><h2 id="guide-background-title">Background reading</h2><p>Research on load carriage shows that a backpack changes the demands of walking and can alter how you move. It doesn’t set a right weight or pace for any one person, which is why this guide starts light and changes one thing at a time.</p>${guide.background.map(b => `<p class="apa-reference">${esc(b.text)} <a href="${esc(b.url)}" rel="noopener noreferrer">${esc(b.url)}</a></p>`).join('')}</section>`;
  return `<div class="wrap inner-page guide-body quick-guide first-three-rucks"><span class="eyebrow">Free guide</span><h1>${esc(guide.title)}</h1><p class="page-lead">${esc(guide.lead)}</p>${guide.intro.map(p => `<p>${esc(p)}</p>`).join('')}${steps}${guideLog()}<section class="guide-next"><p>When short walks feel routine, ${link('/training/ruck-plans/', 'build a repeatable week with a ruck plan')}</p>${newsletter}<p class="guide-related">More in Learn: ${link('/resources/articles/fundamentals-of-rucking-form/', 'Rucking form')} ${link('/resources/articles/rucking-gear-guide/', 'Rucking gear guide')}</p></section>${background}</div>`;
}

export function bindGuide() {
  const button = document.querySelector('#print-guide');
  if (!button || typeof window?.print !== 'function') return;
  button.hidden = false;
  button.addEventListener('click', () => window.print());
}

// ---------------------------------------------------------------------------------------------
// The First Four Group Rucks (paid kit). Only the public description and one worked decision live here.
// The full kit is owner-held and is delivered by the hosted checkout. Never add kit content to this repository.
// ---------------------------------------------------------------------------------------------
export const product = Object.freeze({
  description: 'An organiser’s kit for planning, sharing and handing over a simple local outing with a co-host.',
  intro: 'You’ve offered to lead a ruck. Now you need to tell people where to meet, estimate when they’ll be home, plan an earlier return, and make sure someone else could lead if you couldn’t. This kit takes you through four outings you can run with a co-host. Start with the filled example, use the blank route sheet for your own walk and keep the run sheet on a phone or on paper.',
  included: [
    'A short host’s guide and a filled example covering four outings.',
    'Print-friendly run sheets and editable templates for your route, handover and review.',
    'Ready-to-edit messages for inviting people, changing the route, cancelling and following up.',
    'A one-page set of decisions for a group that stretches out, a blocked route or a host who can’t attend.',
  ],
  fit: 'It suits a small, informal walk on a familiar, accessible route. It isn’t a leadership qualification. If your group includes children or people who need extra support, or the route involves remote terrain, darkness or winter navigation beyond your experience, work within the arrangements of the responsible organisation or choose an easier route.',
  sample: [
    'We’ve promised to finish at 18:50. From the footbridge it took 18 minutes to get back at the pace we expect, and we’ve left 7 minutes spare. We need to turn by 18:25.',
    'At 18:20 we’re only at the bench, and someone wants a slower return. We turn at the bench as a group.',
  ],
});

function purchasePanel(p) {
  if (p.state !== 'live') return `<section class="content-panel purchase-panel" id="buy" aria-labelledby="buy-title"><h2 id="buy-title">Availability</h2><p class="launch-status" role="status">The kit isn’t on sale right now. You can read the sample above.</p></section>`;
  return `<section class="content-panel purchase-panel" id="buy" aria-labelledby="buy-title"><h2 id="buy-title">Get the kit</h2><p class="price-line"><strong>${esc(p.priceLabel)}</strong> <span>${esc(p.priceNote)}</span></p><p class="format-line">${esc(p.formatLabel)} · Edition ${esc(p.edition)}</p><p><a class="button button-primary" href="${esc(p.href)}" rel="noreferrer">Buy the kit ${icon('external', 16)}</a></p><p class="purchase-note">You’ll pay and download on ${esc(p.providerName)}’s checkout. Sold by ${esc(p.sellerName)}. Read the <a href="/terms/#purchases">purchase terms</a> before you buy.</p></section><section class="content-panel purchase-support" id="support" aria-labelledby="support-title"><h2 id="support-title">Missing your download?</h2><p>Check your receipt email first. It has a link back to your files. If you can’t find it, email <a href="mailto:${esc(p.supportEmail)}">${esc(p.supportEmail)}</a> with the order number from your receipt or the email address you bought with, and we’ll help. Never send card details.</p></section>`;
}

export function renderProductPage(resolved = defaultLaunch) {
  const p = resolved.product;
  return `<div class="wrap inner-page guide-body product-page"><span class="eyebrow">Organiser’s kit</span><h1>${esc(p.title)}</h1><p class="page-lead">${esc(product.description)}</p><p>${esc(product.intro)}</p><section class="content-panel" aria-labelledby="included-title"><h2 id="included-title">What’s included</h2><ul class="detail-list">${product.included.map(x => `<li>${esc(x)}</li>`).join('')}</ul><p>${esc(product.fit)}</p></section><section class="content-panel product-sample" id="sample" aria-labelledby="sample-title"><h2 id="sample-title">Preview one planning decision</h2><p>From the kit’s worked example, a fictional after-work walk in a park:</p><blockquote>${product.sample.map(x => `<p>${esc(x)}</p>`).join('')}</blockquote><p><strong>Try it with your own route.</strong> Finish at ____ minus return time ____ minus buffer ____ = latest turn at ____. Name a point you can use to turn earlier.</p></section>${purchasePanel(p)}<section class="product-free" aria-labelledby="free-title"><h2 id="free-title">Prefer to start with the free tools?</h2><p>The crew guides, route brief and after-action review are free and stay free.</p>${link('/resources/ruck-clubs/', 'Crew guides and planning tools')}</section></div>`;
}

export function productCard(resolved = defaultLaunch) {
  const p = resolved.product;
  if (!p.visible) return '';
  return `<aside class="launch-card product-card" aria-labelledby="product-card-title"><span class="eyebrow">For organisers</span><h2 id="product-card-title">${esc(p.title)}</h2><p>${esc(product.description)} Read a worked planning decision before you decide.</p>${link(launchRoutes.product, 'See what’s in the kit')}</aside>`;
}

// ---------------------------------------------------------------------------------------------
// The Next Ruck (newsletter). The subscriber list lives only with the hosted provider.
// ---------------------------------------------------------------------------------------------
export const newsletter = Object.freeze({
  promise: 'One practical idea for your next ruck, every other Thursday.',
  scope: 'We’ll cover things like getting a pack to sit better, picking a route you can repeat and leading a walk where people can keep up.',
  sample: {
    title: 'Pick a place to turn back',
    paragraphs: [
      'When you draw a loop on a map it’s easy to assume you’ll walk the whole thing. Halfway round, the weather changes or a friend wants to slow down. Suddenly the choice is between pushing on or inventing a way home.',
      'This week, try an out-and-back. Before you leave, name two places you could turn. One might be a bench or crossing close to home. The other can be the point you’d normally aim for. On the way out, use the first place to check your pace and how the pack feels. If you want to turn there, you already know the way back.',
      'If you’re walking with someone else, point out both places at the start. “We’ll see how we’re doing at the bridge” makes the choice easy for both of you to bring up.',
    ],
    tryIt: 'Put two turn points in a map or a note. After the walk, write down where you turned and what helped you decide.',
  },
});

function signupPanel(n) {
  if (n.state !== 'live') return `<section class="content-panel signup-panel" id="signup" aria-labelledby="signup-title"><h2 id="signup-title">Sign up</h2><p class="launch-status" role="status">Signup is closed for now. You can still read an issue here.</p></section>`;
  return `<section class="content-panel signup-panel" id="signup" aria-labelledby="signup-title"><h2 id="signup-title">Sign up</h2><p><a class="button button-primary" href="${esc(n.href)}" rel="noreferrer">Sign up by email ${icon('external', 16)}</a></p><p>You’ll sign up on ${esc(n.providerName)}’s page. We only ask for your email address and send a link to confirm it. Every issue has an unsubscribe link. <a href="/privacy/#newsletter">Privacy</a>.</p></section>`;
}

export function renderNewsletterPage(resolved = defaultLaunch) {
  const n = resolved.newsletter;
  const s = newsletter.sample;
  return `<div class="wrap inner-page guide-body newsletter-page"><span class="eyebrow">Newsletter</span><h1>${esc(n.name)}</h1><p class="page-lead">${esc(newsletter.promise)}</p><p>${esc(newsletter.scope)}</p>${signupPanel(n)}<article class="content-panel newsletter-sample" aria-labelledby="sample-issue-title"><span class="eyebrow">Sample issue</span><h2 id="sample-issue-title">${esc(s.title)}</h2>${s.paragraphs.map(x => `<p>${esc(x)}</p>`).join('')}<p><strong>Try it:</strong> ${esc(s.tryIt)}</p></article><p>Just getting started? ${link(launchRoutes.guide, 'Read The First Three Rucks')}</p></div>`;
}

export function newsletterInvite(resolved = defaultLaunch) {
  const n = resolved.newsletter;
  return n.visible ? `<p class="newsletter-invite">${esc(newsletter.promise)} ${link(launchRoutes.newsletter, `Get ${n.name}`)}</p>` : '';
}

// Replaces the former external publication promotion on Home, Learn and Resources.
export function freeGuideFeature(resolved = defaultLaunch) {
  return `<section class="publication-feature launch-feature"><div><span class="eyebrow">Free guide</span><h2>${esc(guide.title)}</h2><p>Get your pack comfortable, pick a route you can repeat, and decide what to change next. No signup needed.</p><a class="button button-primary" href="${launchRoutes.guide}">Read the guide ${icon('arrow', 16)}</a><p>${link('/resources/tools/', 'Printable tools and checklists')}</p>${newsletterInvite(resolved)}</div></section>`;
}
