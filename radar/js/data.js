// Ce caută radarul pe fiecare rețea. Totul se poate schimba din aplicație (Setări);
// aici sunt doar valorile de pornire.
const enc = encodeURIComponent;
// Filtrul Facebook „Postări recente” (parametrul filters este JSON codat în base64).
const FB_RECENT = btoa(JSON.stringify({ 'recent_posts:0': JSON.stringify({ name: 'recent_posts', args: '' }) }));

const CATS = {
  ajutor:   { nume: 'Cer ajutor',   expl: 'Oameni care întreabă ceva despre AI sau automatizări. Aici ajuți concret: cea mai bună ocazie.' },
  discutii: { nume: 'Discuții AI',  expl: 'Postări cu păreri, știri sau experiențe despre AI, unde adaugi ceva util.' },
  grupuri:  { nume: 'Grupuri',      expl: 'Grupuri în care se vorbește despre AI. Intri o dată, apoi verifici zilnic postările noi.' },
  autori:   { nume: 'Autori urmăriți', expl: 'Oamenii și paginile pe care le urmărește radarul. Comentezi primul la postările lor noi.' },
  hashtag:  { nume: 'Hashtaguri',   expl: 'Clipuri noi pe hashtaguri AI în română.' },
  video:    { nume: 'Cer editare video', expl: 'Oameni care caută pe cineva să le monteze clipuri, reels sau TikTok-uri. Vor să plătească acum.' },
  automat:  { nume: 'Cer automatizări AI', expl: 'Oameni care caută pe cineva pentru un chatbot, răspunsuri automate sau AI în firmă.' },
  linkedin: { nume: 'Cereri pe LinkedIn', expl: 'Aceleași cereri, pe LinkedIn, din ultima săptămână.' },
};

const NETS = {
  tiktok: {
    nume: 'TikTok', scurt: 'TikTok', cont: 'Contul tău TikTok',
    tinta: [3, 5],
    rezumat: 'Clipuri recente în română despre AI, ChatGPT și automatizări, mai ales cele unde oamenii pun întrebări în comentarii. Plus hashtagurile AI românești.',
    criterii: [
      'Clipuri din ultimele 7 zile, în română',
      'Autorul sau cei din comentarii întreabă ceva („cum ai făcut?”, „ce aplicație e?”)',
      'Creatori mici și mijlocii (sub ~100k urmăritori): acolo comentariul tău se vede',
      'Sari peste: clipuri virale cu mii de comentarii, reclame, politică, alte limbi',
    ],
    cauta: {
      ajutor: ['cum folosesc ChatGPT', 'ce aplicație AI folosești', 'AI pentru afaceri', 'automatizare cu AI'],
      discutii: ['inteligență artificială', 'ChatGPT română', 'Claude AI', 'agent AI', 'AI antreprenori'],
      hashtag: ['inteligentaartificiala', 'chatgptromania', 'airomania', 'antreprenorromania', 'automatizare'],
      autori: [],
    },
    url: {
      ajutor: q => `https://www.tiktok.com/search/video?q=${enc(q)}`,
      discutii: q => `https://www.tiktok.com/search/video?q=${enc(q)}`,
      hashtag: q => `https://www.tiktok.com/tag/${enc(q.replace(/^#/, ''))}`,
      autori: q => /^https?:/.test(q) ? q : `https://www.tiktok.com/search/user?q=${enc(q)}`,
    },
  },
  linkedin: {
    nume: 'LinkedIn', scurt: 'LinkedIn', cont: 'Profilul personal',
    tinta: [3, 5],
    rezumat: 'Postări din ultima săptămână unde antreprenori, freelanceri sau manageri vorbesc despre AI ori cer o recomandare. Grupuri LinkedIn despre AI. Postările noi ale autorilor urmăriți (inclusiv F21 digital).',
    criterii: [
      'Postări din ultimele 7 zile (căutarea e sortată după dată)',
      'Autor român, subiect AI, automatizare, productivitate sau afaceri',
      'Postări cu 5–150 de reacții: destul de vii, dar nu îngropate în comentarii',
      'Sari peste: oferte de job, anunțuri pur promoționale, politică',
    ],
    cauta: {
      ajutor: ['recomandați un tool AI', 'cum folosiți ChatGPT', 'automatizare procese firmă', 'are cineva experiență AI'],
      discutii: ['inteligență artificială', 'AI în afaceri', 'agenți AI', 'automatizare afaceri', 'AI antreprenori'],
      grupuri: ['inteligență artificială', 'AI România', 'antreprenori România', 'automatizare'],
      autori: ['F21 digital', 'Ciobanu', 'Diaconescu', 'Borsan', 'Lorand'],
    },
    url: {
      ajutor: q => `https://www.linkedin.com/search/results/content/?keywords=${enc(q)}&sortBy=%22date_posted%22&datePosted=%22past-week%22`,
      discutii: q => `https://www.linkedin.com/search/results/content/?keywords=${enc(q)}&sortBy=%22date_posted%22&datePosted=%22past-week%22`,
      grupuri: q => `https://www.linkedin.com/search/results/groups/?keywords=${enc(q)}`,
      autori: q => /^https?:/.test(q) ? q : `https://www.linkedin.com/search/results/all/?keywords=${enc(q)}`,
    },
  },
  fbbiz: {
    nume: 'Facebook business', scurt: 'FB business', cont: 'Pagina „Marian dirijorai”',
    tinta: [3, 5],
    rezumat: 'Postări recente ale antreprenorilor și firmelor mici care se plâng de lipsa de timp, de munca repetitivă sau întreabă cum să folosească AI. Grupuri de antreprenori unde pagina poate comenta. Comentezi ca pagina „Marian dirijorai”.',
    criterii: [
      'Înainte de comentariu: comută pe pagina „Marian dirijorai” (poza de profil de lângă caseta de comentariu)',
      'Postări recente de la antreprenori, IMM-uri, freelanceri',
      'Probleme pe care AI le rezolvă: timp, oferte, facturi, mesaje, programări, conținut',
      'Sari peste: postări personale, politică, concursuri, grupuri care nu acceptă pagini',
    ],
    cauta: {
      ajutor: ['nu am timp afacere', 'cum automatizez', 'ChatGPT pentru firmă', 'recomandați program facturi', 'angajat sau automatizare'],
      discutii: ['AI pentru afaceri', 'antreprenori AI', 'digitalizare firmă', 'productivitate antreprenor'],
      grupuri: ['antreprenori România', 'afaceri mici', 'IMM România', 'freelanceri România', 'marketing online'],
      autori: [],
    },
    url: {
      ajutor: q => `https://www.facebook.com/search/posts?q=${enc(q)}&filters=${FB_RECENT}`,
      discutii: q => `https://www.facebook.com/search/posts?q=${enc(q)}&filters=${FB_RECENT}`,
      grupuri: q => `https://www.facebook.com/search/groups?q=${enc(q)}`,
      autori: q => /^https?:/.test(q) ? q : `https://www.facebook.com/search/top?q=${enc(q)}`,
    },
  },
  fbpers: {
    nume: 'Facebook personal', scurt: 'FB personal', cont: 'Profilul tău personal',
    tinta: [3, 5],
    rezumat: 'Grupuri românești despre AI și ChatGPT, și postări recente unde cineva cere ajutor cu un prompt, un tool sau o automatizare. Aici ești Marian, omul care se pricepe și ajută.',
    criterii: [
      'Grupuri AI / ChatGPT românești: verifici „Noutăți” sau „Postări recente”',
      'Întrebări fără răspuns bun încă (puține comentarii): răspunsul tău e primul util',
      'Postările prietenilor și ale autorilor urmăriți despre AI',
      'Sari peste: dezbateri „AI ne ia joburile”, politică, lanțuri, concursuri',
    ],
    cauta: {
      ajutor: ['ajutor ChatGPT', 'prompt nu merge', 'ce AI recomandați', 'cum fac cu AI', 'are cineva experiență cu Claude'],
      discutii: ['inteligență artificială', 'ChatGPT', 'Claude AI', 'AI România'],
      grupuri: ['ChatGPT România', 'inteligență artificială România', 'AI România', 'prompturi ChatGPT', 'automatizări AI'],
      autori: ['Ciobanu', 'Diaconescu', 'Borsan', 'Lorand'],
    },
    url: {
      ajutor: q => `https://www.facebook.com/search/posts?q=${enc(q)}&filters=${FB_RECENT}`,
      discutii: q => `https://www.facebook.com/search/posts?q=${enc(q)}&filters=${FB_RECENT}`,
      grupuri: q => `https://www.facebook.com/search/groups?q=${enc(q)}`,
      autori: q => /^https?:/.test(q) ? q : `https://www.facebook.com/search/top?q=${enc(q)}`,
    },
  },
};
// Clienți: nu e încălzire, e vânătoare de cereri. Cineva întreabă „cine îmi poate face X?”
// pentru exact ce vinzi tu (editare video, automatizări AI). Aici ai voie să te oferi, discret.
NETS.clienti = {
  nume: 'Clienți', scurt: 'Clienți', cont: 'Profilul personal (în grupuri) sau pagina „Marian dirijorai”',
  tinta: [2, 5],
  rezumat: 'Postări recente în care cineva cere o recomandare pentru editare video (reels, TikTok, montaj) sau pentru automatizări AI (chatbot, răspunsuri automate, AI în firmă). Omul are deja banii pregătiți și caută cui să-i dea.',
  criterii: [
    'Doar postări în care cineva CERE (nu cei care își oferă serviciile)',
    'Din ultimele 7 zile; cele din ultimele 48 de ore au cea mai mare șansă',
    'Răspunzi cu un sfat concret, apoi te oferi pe scurt: „dacă vrei, îți fac o probă”',
    'Citește regulile grupului: unde reclama e interzisă, scrii doar sfatul și „îți scriu în privat dacă vrei”',
    'Cel mult 5 pe zi și niciodată același text copiat',
  ],
  cauta: {
    video: ['caut editor video', 'cine îmi face reels', 'editare video', 'montaj video', 'clipuri tiktok firmă', 'recomandați un videograf', 'editare clipuri'],
    automat: ['chatbot firmă', 'răspunsuri automate', 'cine se pricepe la AI', 'automatizare firmă', 'recomandați automatizare', 'ChatGPT pentru afacere', 'asistent virtual'],
    linkedin: ['caut editor video', 'recomandați automatizare', 'chatbot firmă', 'video editor freelance'],
    grupuri: ['antreprenori România', 'creatori de conținut România', 'marketing online România', 'afaceri locale', 'freelanceri România'],
  },
  url: {
    video: q => `https://www.facebook.com/search/posts?q=${enc(q)}&filters=${FB_RECENT}`,
    automat: q => `https://www.facebook.com/search/posts?q=${enc(q)}&filters=${FB_RECENT}`,
    linkedin: q => `https://www.linkedin.com/search/results/content/?keywords=${enc(q)}&sortBy=%22date_posted%22&datePosted=%22past-week%22`,
    grupuri: q => `https://www.facebook.com/search/groups?q=${enc(q)}`,
  },
};
const NET_ORDER = ['tiktok', 'linkedin', 'fbbiz', 'fbpers', 'clienti'];

// Regulile comentariului. Radarul nu publică nimic singur: tu trimiți fiecare comentariu.
const REGULI = [
  'Ajuți întâi: un sfat concret pe care omul îl poate folosi azi',
  'Fără link, fără „scrie-mi în privat”, fără vânzare (excepție: fila Clienți, unde omul a cerut chiar o recomandare)',
  '2–4 fraze, pe limba postării, cu o întrebare la final dacă are sens',
  'Nu pui același text pe mai multe postări',
  'Comentezi doar ce ai citit cu adevărat; dacă nu ai ce adăuga, sari',
];

// Tipuri de postări și ciorne. {subiect} se înlocuiește cu ce scrii tu.
const TIPURI = {
  ajutor: {
    nume: 'Cere ajutor',
    personal: [
      'Pentru {subiect} eu aș începe simplu: scrie-i AI-ului exact ce vrei să obții, pentru cine și cum arată un rezultat bun, apoi cere-i să te întrebe ce-i lipsește înainte să răspundă. Diferența e mare. Ce ai încercat până acum?',
      'Am trecut prin asta cu {subiect}. Ce m-a ajutat: împart treaba în pași mici și îi dau AI-ului un exemplu de rezultat bun. La pasul cu problema de obicei se vede unde se blochează. La ce pas te-ai oprit?',
      'Bună întrebare. La {subiect}, cel mai des greșeala e că cerem totul dintr-o bucată. Încearcă întâi doar primul pas și verifică rezultatul, apoi continui. Dacă-mi spui ce tool folosești, îți zic și ce setare să cauți.',
    ],
    business: [
      'La {subiect} vedem des aceeași problemă: se încearcă totul dintr-odată. Începeți cu un singur pas repetitiv, descris clar (ce intră, ce trebuie să iasă), și abia apoi adăugați restul. Ce parte vă ia cel mai mult timp acum?',
      'Pentru {subiect} un prim pas care merge aproape mereu: scrieți regulile pe care le aplicați deja manual, pe puncte. Cu lista asta, orice tool AI lucrează mult mai bine. Ce ați folosit până acum?',
    ],
  },
  experienta: {
    nume: 'Împărtășește o experiență',
    personal: [
      'Foarte bine spus despre {subiect}. La mine a funcționat și să-i dau AI-ului regulile mele scrise, nu doar sarcina: de acolo a început să sune a mine. Tu cum ai ajuns la varianta asta?',
      'Mi-a plăcut partea cu {subiect}. Eu am observat același lucru: rezultatul bun vine din a doua-a treia iterație, nu din prima. Ai un obicei anume când corectezi ce iese?',
    ],
    business: [
      'Exemplu bun cu {subiect}. Vedem la antreprenori că pasul ăsta economisește cel mai mult timp când e făcut o dată, bine, și apoi refolosit. Ați măsurat cât timp vă scoate pe săptămână?',
    ],
  },
  opinie: {
    nume: 'Știre sau opinie despre AI',
    personal: [
      'Interesant unghi despre {subiect}. Eu cred că diferența nu o face tool-ul, ci cine știe ce să-i ceară. Pentru o afacere mică asta înseamnă mai mult timp, nu mai puțini oameni. Tu cum vezi partea practică?',
      'Despre {subiect}: tehnologia merge repede, dar la firmele mici întrebarea rămâne tot „ce fac concret luni dimineață?”. Acolo e valoarea. Ce ai testa primul?',
    ],
    business: [
      'Pentru antreprenori, {subiect} contează doar dacă se traduce într-o sarcină concretă care dispare din agendă. Asta e testul pe care îl recomandăm: ce nu mai faceți manual de săptămâna viitoare?',
    ],
  },
  timp: {
    nume: 'Se plânge de lipsa de timp',
    personal: [
      'Te înțeleg, am lucrat și eu mult timp 13 ore pe zi. Ce m-a ajutat cel mai mult: am notat o săptămână tot ce fac repetitiv, iar la {subiect} am dat primul lucru unui asistent AI. Ce te mănâncă cel mai mult timp acum?',
    ],
    business: [
      'Aproape la fiecare antreprenor cu care vorbim, {subiect} e printre primele lucruri care se pot muta de pe umerii lui. Un exercițiu simplu: notați o săptămână ce faceți de mai mult de trei ori. Lista aia e harta automatizărilor.',
    ],
  },
  reusita: {
    nume: 'Anunț sau reușită',
    personal: [
      'Felicitări pentru {subiect}! Se vede munca din spate. Care a fost partea cea mai grea până aici?',
      'Bravo pentru {subiect}! Mi-ar plăcea să aflu ce ai face diferit dacă ai lua-o de la capăt.',
    ],
    business: [
      'Felicitări pentru {subiect}! Proiecte ca acesta arată cât de mult contează pașii mici făcuți constant. Succes mai departe!',
    ],
  },
  cere_video: {
    nume: 'Cere editare video (client)',
    personal: [
      'Pentru {subiect}, sfatul meu: cere-i editorului ca primele 2 secunde să fie cea mai tare frază, fără intro, și subtitrări mari, pentru că majoritatea se uită fără sunet. Eu fac montaj de clipuri și reels din filmări brute. Dacă vrei, îți fac un clip de probă din materialul tău, ca să vezi stilul.',
      'Te pot ajuta cu {subiect}. Lucrez cu filmări brute: tai pauzele, pun subtitrări și fac varianta verticală pentru TikTok și reels. Trimite-mi un clip și îți arăt cum ar ieși, fără obligații.',
    ],
    business: [
      'Pentru {subiect} vă putem ajuta: montăm clipuri și reels din filmările voastre brute, cu subtitrări și tăieturi pe ritm. Dacă vreți, facem un clip de probă din materialul vostru, ca să vedeți stilul înainte să decideți.',
    ],
  },
  cere_ai: {
    nume: 'Cere automatizare AI (client)',
    personal: [
      'La {subiect}, primul pas e să notezi ce se repetă zilnic, de exemplu aceleași întrebări de la clienți sau aceleași mesaje. Exact acolo un asistent AI îți scoate cele mai multe ore. Eu construiesc astfel de automatizări. Dacă vrei, îți spun în 10 minute ce s-ar putea automatiza la tine.',
      'Pentru {subiect} se poate face destul de simplu: un asistent care răspunde la întrebările repetitive și îți trimite ție doar ce contează. Am făcut asta pentru câteva afaceri. Dacă îmi spui ce primești cel mai des, îți zic cum ar arăta.',
    ],
    business: [
      'Pentru {subiect} construim automatizări cu AI: răspunsuri la mesaje, programări, oferte. Recomandarea noastră e să începeți cu un singur proces repetitiv. Dacă vreți, facem o discuție scurtă și vă arătăm ce s-ar putea automatiza la voi.',
    ],
  },
};
