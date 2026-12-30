/* Privacy policy, terms of use, and how to delete an account: plain pages at /privacy, /terms and
   /delete-account, for the website and the phone app. They say what this software does. When it
   starts to keep, send or delete something else, change them here, and the version with it: the
   date below is what members agree to, and they are asked again when it is a new one. */
export const VERSION = '2026-12-31';

const escape = value => String(value).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const list = items => `<ul>${items.map(item => `<li>${item}</li>`).join('')}</ul>`;

const PRIVACY = ({ who, mail, hosting }) => `
<p>This page tells you what Transforma, the website and the phone app, keeps about you, why, who can see it, and how to get rid of it. We do not sell your data, we show no advertising, and we do not track you across other websites or apps.</p>

<h2>Who is responsible</h2>
<p>${who} runs this service and is responsible for your data. For every question or request about it, write to ${mail}.</p>

<h2>What we keep</h2>
${list([
    '<b>Your profile:</b> the name you type, when you joined, and the public half of your passkey. Your fingerprint, face or PIN never leaves your device, and we never receive them. We do not ask for your email address or phone number to sign up.',
    '<b>Your training:</b> plans, workouts, sets, weights, times, effort, body weight, your own exercises, notes and settings. If you look for a ready-made plan: how long you have trained, where and how often, and the plan you chose.',
    '<b>Your details, if you answer the questions:</b> goal, sex, year of birth, height, weight, daily activity, what you eat, allergies, meals, and health: conditions, pregnancy, medicine and injuries. You can skip every question. If you have a trainer, they can fill in or correct the copy you share with them.',
    '<b>Coaching, if you join a trainer:</b> the plans they give you, workouts you do from them, your feedback on a workout (this can include pain you report), weekly check-ins with body weight and notes, diet plans with their daily targets, the meals you mark (eaten, skipped or something else), what you ate instead with its estimated calories, and your notes on them, fees and whether they are paid, and a WhatsApp number if you choose to give one.',
    '<b>If you are a trainer:</b> your trainer name, time zone and WhatsApp number, your templates, your invitations with the names you type, and your payment links.',
    '<b>Notifications, if you allow them:</b> the address of your phone or browser that messages are sent to.',
    '<b>AI Coach, if this service offers it and you turn it on:</b> your answers to its questions, its suggestions, and when you agreed.',
    '<b>Technical records:</b> our web server notes the internet address, time and page of a request, to keep the service running and safe.'
  ])}
<p>Body weight, training, pain, what you eat and many of your details can count as health data. We keep them only because you, or your trainer for you, enter them, and only to show them to you and to your trainer. Your trainer uses your details to plan your training and food: the app works out suggested daily calories and meals from them, and leaves out foods with an allergy you ticked. With some health conditions it suggests no numbers. When a meal is often not eaten as planned, or no meals are marked for some days, the app points this out to your trainer. We never use any of this for advertising.</p>

<h2>Why we may use it</h2>
${list([
    'To give you what you signed up for: saving your training, showing it on all your devices, and coaching.',
    'Because you agreed: health data, notifications, sharing with a trainer, and the AI Coach. You can take each of these back at any time.',
    'To keep the service safe and working, and where a law requires it.'
  ])}

<h2>Who can see it</h2>
${list([
    '<b>Your trainer</b>, only after you accept their invitation and only while coaching is active: your workout and weight history, the plans they gave you, the meals you mark with your notes, your feedback, check-ins and fees. When coaching ends, they can no longer see your records.',
    '<b>Your details</b> stay with you until you press Send. Before that, your trainer does not see them and is not told that they exist. After that, your trainer can see and correct the copy you sent while coaching is active. When coaching ends, that copy is deleted and your own answers stay with you.',
    `<b>The people who run this service</b> can see accounts, workouts and details where they need to, for example to help you or to repair something. That is ${who}.`,
    `<b>Our hosting:</b> the data is stored on a server${hosting ? ` at ${hosting}` : ' that we rent or own'}.`,
    '<b>Notifications</b> travel through Google Firebase for the Android app, and through the maker of your browser (such as Google, Apple or Mozilla) for the website. A client’s message says that something changed, for example “Your trainer sent you a workout.”, or that your trainer, by name, needs a few details. If you switch on the reminder for meals, one says in the evening that some are not marked yet, and not which. A trainer’s message can contain the client’s name and what they did, such as the workout and the number of sets. A message never contains your health answers.',
    '<b>The AI Coach</b>, only if you turn it on, sends your training data to the AI company that is named on the screen where you agree. That screen also shows what is sent. The health answers in “Your details” are not sent.',
    '<b>WhatsApp and payment pages</b> open only when you tap them. What you do there is between you, them and your trainer. We do not process payments and never see your card.'
  ])}
<p>These companies may handle data in other countries than yours. Apart from this we give data to nobody, unless a law forces us to.</p>

<h2>On your device</h2>
<p>The website and the app keep a copy of your training on your device, so you can train without internet. Meals you mark without internet wait there until they can be sent. The website sets one cookie, which keeps you signed in. There are no advertising or tracking cookies.</p>

<h2>How long we keep it</h2>
${list([
    'Your data stays until you delete it or your account.',
    'When you change or delete a workout, a weight or a plan, the earlier version is kept for up to 30 days, so that nothing is lost by mistake. If you delete your account, these versions are deleted right away.',
    'Before each update we make a safety copy of the whole server. The ten newest are kept, and each update removes the oldest. Something you delete can stay in such a copy until then. We use them only if the live data is lost.'
  ])}

<h2>Your choices</h2>
${list([
    '<b>See and take your data:</b> it is all in the app, and Settings → Export backup gives you a file.',
    '<b>Correct it:</b> you can change what you entered in the app.',
    '<b>Remove your details:</b> Settings → Your details. You can change or remove every answer there. While you have a trainer, the copy you sent changes with it.',
    '<b>Delete your account:</b> Settings → Delete my account. See <a href="/delete-account">what is deleted and what stays</a>.',
    `<b>Anything else</b>, such as a copy, a correction, an objection, or help after you lost your passkey: write to ${mail}. You may also complain to the data protection authority where you live.`
  ])}

<h2>Safety</h2>
<p>Everything travels encrypted. There are no passwords that could be stolen, because you sign in with a passkey. No service can promise perfect safety. If something happens that puts your data at risk, we tell you and the authorities where the law requires it.</p>

<h2>Age</h2>
<p>Transforma is for people who are 18 or older. If you think that somebody younger has an account, write to us and we delete it.</p>

<h2>Changes</h2>
<p>When this policy changes in a way that matters to you, the app shows it and asks you again. The date at the top is the date of this version.</p>`;

const TERMS = ({ who, mail }) => `
<p>These are the rules for using Transforma, the website and the phone app. By ticking the box when you sign up, or when the app asks you, you agree to them.</p>

<h2>Who we are</h2>
<p>${who} runs this service. You reach us at ${mail}.</p>

<h2>Who can use it</h2>
<p>You must be 18 or older. Give a name your trainer can recognise, and do not pretend to be somebody else.</p>

<h2>Your health comes first</h2>
<p><b>Transforma is not a doctor and does not give medical advice.</b> Exercises, plans, diets, numbers, calories, 3D lessons and AI suggestions are general information. Calories are estimates. Training can cause injuries. Ask a doctor before you start if you are ill, injured, pregnant or not sure. Stop when something hurts, and call your local emergency number in an emergency. You decide what you lift and eat.</p>

<h2>Your account</h2>
${list([
    'You sign in with a passkey. Look after the phone and the account it is kept in, such as your Google or Apple account.',
    'If you lose your passkey, we may not be able to give you access to the old account again.',
    'You can stop at any time, and delete your account in Settings.'
  ])}

<h2>Trainers and clients</h2>
${list([
    'Trainers work for themselves. They are not our employees, and we do not check their training or certificates. What a trainer advises, promises or charges is between the trainer and the client.',
    'When you accept a trainer’s invitation, you agree that they can see your workout and weight history, plans, the meals you mark, feedback, check-ins, fees and the details you send them while coaching is active. Either of you can end it at any time.',
    'Trainers use what they learn about clients only for coaching, keep it to themselves, and follow the law where they work.',
    'Fees are paid outside Transforma. We take no payments, hold no money and give no refunds. A fee shows as paid when the trainer says so.',
    'Trainers keep their own records of what they were paid. The fees in Transforma are deleted when the client deletes their account.'
  ])}

<h2>What you may not do</h2>
${list([
    'Break the law, or harm, insult or deceive others.',
    'Look at or change other people’s data, or try to get around the protection of the service.',
    'Overload the service, or send harmful software or advertising through it.'
  ])}
<p>We can limit or close an account that breaks these rules.</p>

<h2>What you enter</h2>
<p>Your workouts, plans and notes stay yours. You let us store and show them as far as the service needs it. The <a href="/privacy">privacy policy</a> says what happens with your data.</p>

<h2>What we can promise</h2>
<p>We work with care, but the service is offered as it is. It can be interrupted, contain mistakes, or end. Export a backup now and then. If we have to close it, we say so in the app beforehand where we can.</p>
<p>As far as the law allows, we are not responsible for injuries, losses or damage that come from using the service, from what a trainer or client does, or from other companies’ services. This does not limit rights that the law gives you and that cannot be taken away, for example when we act with intent or gross negligence.</p>

<h2>The software</h2>
<p>The program behind Transforma is free and open source under the AGPL v3 licence. That licence, and not these terms, says what you may do with the code.</p>

<h2>Changes</h2>
<p>If these terms change in a way that matters, the app shows it and asks you again. If you do not agree, you can delete your account.</p>`;

const DELETING = ({ mail }) => `
<p>You can delete your Transforma account and your data yourself, in the app or here on the website. It happens at once and cannot be undone.</p>

<h2>In the app or on the website</h2>
<ol>
<li>Open <b>Settings</b>.</li>
<li>If you want to keep your workouts, use <b>Export backup</b> first.</li>
<li>Tap <b>Delete my account</b> and read what will be deleted.</li>
<li>Confirm with your passkey: your fingerprint, face or PIN.</li>
</ol>
<p><a class="button" href="/#/delete-account">Delete my account on this website</a></p>
<p>You do not need the app for this. Sign in here with the same passkey as in the app.</p>

<h2>You cannot sign in any more?</h2>
<p>Write to ${mail || 'the person who runs this service'} with the name of your profile and roughly when you made it. We first check that the account is yours, then we delete it.</p>

<h2>What is deleted</h2>
${list([
    'Your profile, name and passkey on our server.',
    'All workouts, plans, body weight, notes and settings.',
    'Your details: your own answers, health included, and every copy shared with a trainer.',
    'Coaching: plans your trainer gave you, the meals you mark, feedback, check-ins, messages, fees and payments, WhatsApp number and invitations.',
    'AI Coach answers, and the addresses for notifications.'
  ])}

<h2>What stays</h2>
${list([
    '<b>If you are a trainer:</b> your clients keep their own workouts, the plans and answers you gave them, and their payments. Your name and contact data are removed there.',
    '<b>Safety copies</b> of the server, until newer ones have replaced them. The ten newest are kept, and one is made before each update.',
    '<b>If you shared a browser with somebody else:</b> a safety copy of an old page that also holds workouts which may be theirs, for up to 30 days.',
    '<b>Copies on your other devices</b>, until you sign out there or remove the app. Your passkey stays in your phone or password manager until you remove it there.'
  ])}
<p>You can also delete single workouts, weights and plans in the app, or everything you logged with Settings → Reset everything, and keep your account.</p>`;

const NOBODY = '<p>The person who runs this server has not published this page yet. Ask them how they handle your data.</p>';

const PAGES = {
  '/privacy': ['Privacy policy', PRIVACY], '/terms': ['Terms of use', TERMS], '/delete-account': ['Delete your account', DELETING]
};
const STYLE = `:root{color-scheme:light dark}body{margin:0;font:17px/1.6 system-ui,sans-serif;background:#f3f2f2;color:#201e1d}
main{max-width:42rem;margin:0 auto;padding:2rem 1.25rem 4rem}h1{font-size:2rem;line-height:1.2;margin:.5rem 0}h2{font-size:1.25rem;line-height:1.3;margin:2rem 0 .5rem}
li{margin:.5rem 0}ul,ol{padding-left:1.4rem}a{color:inherit}nav a{display:inline-block;padding:.75rem 1.25rem .75rem 0}.date{opacity:.75}
.button{display:inline-block;padding:.75rem 1.25rem;border-radius:.75rem;background:#201e1d;color:#fff;font-weight:600;text-decoration:none}
@media(prefers-color-scheme:dark){body{background:#201e1d;color:#f3f2f2}.button{background:#f3f2f2;color:#201e1d}}`;

/** env: OPERATOR_NAME and OPERATOR_EMAIL, both or none, and OPERATOR_HOSTING. `version`: what members agree to, or null. */
export function legalService(env = {}) {
  const [name, email, hosting] = ['OPERATOR_NAME', 'OPERATOR_EMAIL', 'OPERATOR_HOSTING'].map(key => (env[key] || '').trim());
  if (!name !== !email) throw new Error('OPERATOR_NAME and OPERATOR_EMAIL only work together');
  if (email && !/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(email)) throw new Error('OPERATOR_EMAIL is not an email address');
  const about = { who: escape(name), mail: email && `<a href="mailto:${escape(email)}">${escape(email)}</a>`, hosting: escape(hosting) };
  return {
    version: name ? VERSION : null,
    paths: Object.keys(PAGES),
    page(path) {
      const [title, write] = PAGES[path];
      const text = name || path === '/delete-account' ? write(about) : NOBODY;
      const links = Object.entries(PAGES).filter(([other]) => other !== path).map(([other, [label]]) => `<a href="${other}">${label}</a>`).join(' ');
      return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · Transforma</title><style>${STYLE}</style></head><body><main><p>Transforma</p><h1>${title}</h1>${name ? `<p class="date">Version of ${VERSION}</p>` : ''}${text}<nav>${links}</nav></main></body></html>`;
    }
  };
}
