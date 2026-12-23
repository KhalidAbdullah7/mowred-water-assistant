// Situations that come before any topic: danger, private numbers, unsafe requests and requests only a person can handle.
// Each rule combines word groups (who, what happened, to what) instead of listing whole sentences, so new wording still matches.
import { WHAT_IF } from './hazard.mjs';
import { CONTACT, normalize } from './normalize.mjs';

const L = '(?<=^| )';
const R = '(?= |$)';
const PRE = '(?:[وف])?(?:بال|عال|هال|كال|لل|ال|[بلعك])?';
// Arabic items allow attached prefixes. A trailing "~" allows any ending.
const any = (list) => list.trim().split(/\s*,\s*/).map((w) => w.replace(/~/g, '\\S*')).join('|');
const ar = (list) => `${L}${PRE}(?:${any(list)})${R}`;
const en = (list) => `${L}(?:${any(list)})${R}`;
const rx = (...parts) => new RegExp(parts.join('|'));
const near = (a, b, gap = 6) => `(?:${a})(?: \\S+){0,${gap}} ?(?:${b})`;
const both = (a, b, gap) => `${near(a, b, gap)}|${near(b, a, gap)}`;

// ---------- illness ----------

const SYMPTOM_AR = ar(`استفرغ~, يستفرغ~, تستفرغ~, نستفرغ~, استفراغ~, مستفرغ~, تقيا~, تقيو~, تقيي, يتقيا~, تتقيا~, نتقيا~, قيء, اسهال~, مغص~, غثيان~, لوعه, لوعه كبد, كبدي لايعه, لايعه كبد~,
  تسمم, تسممت, تسممنا, تسمموا, تسممه, متسمم~, انسمم~, طفح, طفح جلدي, حكه, حكاك, يحك, تحك, يهرش, تهرش, يدوخ, دايخ, دايخه, دوخه, اغمي, يغمي`);
const BODY_AR = ar('بطن~, بطون~, بطوننا, معدت~, كبد~, امعا~, مصارين~, كرش~');
const HURT_AR = ar('يوجع~, توجع~, وجع~, يعور~, تعور~, عورن~, عورت~, الم, الام, يالم~, تالم~, موجوع~, تمغص~, يمغص~, متوجع~, ملتهب~, مقلوب~, منفوخ~');
const WEAK_AR = ar(`مرض~, يمرض~, نمرض, مريض~, مرضان~, تعب, تعبت, تعبوا, تعبنا, تعبان~, يتعب, حراره, حرارته, حرارتها, حمي, سخونه, مسخن~, يطرش, طرش, طرشت, صداع, حبوب, حساسيه, احمرار,
  المستشفي, للمستشفي, الطواري, الاسعاف, دكتور, طبيب, انتكس~, ساءت حال~, موب طبيعي~`);
const DRANK_AR = ar('شرب~, يشرب~, نشرب~, شارب~, استعمل~, استخدم~, تروش~, استحم~, سبح~, تسبح~, غسلت وجه~, توضي~');
const WATER_AR = ar('مويه, مويا, مياه, ماء, مويتكم, مايكم, مياهكم, ماكم, وايت, صهريج, خزان, تعبيه, عبينا, عبيت, التوصيله');
const PERSON_AR = ar('ولد~, بنت~, طفل~, اطفال~, عيال~, ابن~, زوج~, امي, ابوي, اهلي, عايلت~, جدت~, اخوي, اختي, كلنا, البيت كله, انا, احنا, رضيع~, بزر~, خدام~, عامل~');

const SYMPTOM_EN = en(`vomit~, throw up, throws up, throwing up, threw up, thrown up, puk~, diarrh~, food poison~, nausea~, nauseous, queasy, rash, rashes, itchy, itching, blisters, hives,
  been poisoned, got poisoned, poisoned us, poisoned me, stomach ache, stomach aches, stomachache, stomach pain, stomach pains, stomach cramps, stomach bug, upset stomach, bellyache, tummy ache, tummy pain, the runs, passed out, fainted, collapsed,
  sick from, sick after, sick since, ill from, ill after, ill since, made us sick, made me sick, made us ill, made me ill, making us sick, making me sick, makes us sick, feel sick, feeling sick, feels sick, feel ill, feeling ill, fell ill, felt sick, felt ill, got sick, gotten sick, getting sick, got ill, falling ill, violently ill, seriously ill, throwing everything up`);
const BODY_EN = en('stomach, stomachs, tummy, tummies, belly, bellies, guts, throat, skin');
const HURT_EN = en('hurt, hurts, hurting, ache, aches, aching, pain, pains, painful, cramp, cramps, cramping, upset, burning, burns, swollen, irritated');
const WEAK_EN = en('are ill, is ill, am ill, was ill, were ill, been ill, so ill, very ill, really ill, sick, unwell, poorly, fever, feverish, dizzy, headache, headaches, to hospital, to the hospital, in hospital, in the hospital, clinic, doctor, ambulance, emergency room, allergic, allergy, bad reaction, weak, infection');
const CAUSE_EN = en('water, tanker, tank, drank, drink, drinking, drunk, washed, showered, bathed, shower, bath');
const NOT_ILL = rx(en('sick of, sick and tired, sick leave, worried sick, driver is sick, driver is ill, driver was sick, driver got sick, driver called in sick'), ar('السواق مريض, السواق تعبان, السائق مريض, السايق مريض, السايق تعبان'));

const ILL = rx(SYMPTOM_AR, both(BODY_AR, HURT_AR, 3), SYMPTOM_EN, both(BODY_EN, HURT_EN, 3));
// "Return" also means vomit, so it counts only for a person who drank.
const RETURN_AR = ar('يرجع, ترجع, رجعت, نرجع, ترجيع, رجع');
const ILL_WEAK = rx(both(WEAK_AR, DRANK_AR, 8), near(near(PERSON_AR, RETURN_AR, 2), DRANK_AR, 6), near(DRANK_AR, near(PERSON_AR, RETURN_AR, 2), 6), near(`(?:${PERSON_AR})(?: \\S+){0,3} ?(?:${WEAK_AR})`, WATER_AR, 7), near(WATER_AR, `(?:${ar('مرض~, تعبت, تعبوا, تعبنا, تعبان~, سمم~, سبب~ مرض')})`, 4), both(WEAK_EN, CAUSE_EN, 9));
// Refund wording shares the verb "return" with one word for vomiting.
const MONEY = rx(ar('فلوس~, مبلغ~, المبلغ, حساب~, استرداد, رصيد~, دراهم~'), en('money, refund, amount'));

// ---------- danger ----------

const DRIVER = rx(ar('سائق~, سواق~, سايق~, مندوب~, السايس, رجال, الرجال, عامل~, واحد, شخص'), en('driver, drivers, he, him, his, man, guy, worker, someone, somebody, they'));
const THREAT = rx(
  ar(`هدد~, يهدد~, تهدد~, مهدد~, تهديد~, تحرش~, يتحرش~, متحرش~, اعتدي~, يعتدي~, تعدي علي~, اعتداء~, تهجم~, يتهجم~, هجم علي~, ضربني, يضربني, ضربنا, بيضرب~, ضرب ولد~, ضرب اخ~, ضرب ابن~, ضرب العامل, ضربه علي~, رفع يده علي~, مد يده علي~, دفني, دزني, دفعني بيد~, مسكني,
    سكين~, سلاح~, مسدس~, يلاحق~, لاحقني, لحقني, يلحقني, يتبعني, يراقبني, يراقب بيتي, توعد~, يتوعد~, بيرجع لي, بيجيني بالليل, بيكسر~, يبتز~, ابتز~`),
  near(ar('مسك, مسكها, مسكني, سحب, سحبني, شد, جر'), ar('يد, يدي, يدها, ذراع~, ملابس~, بالقوه, غصب'), 3),
  en(`threat, threats, threaten, threatens, threatened, threatening, assault, assaulted, attacked, attacking me, punched, slapped, fist, fists, swung at me, swung at my son, swung at my husband, lunged at~, spat at~, raised his hand, tried to hit, went for me, pinned me, cornered me, hit me, hit my son, hit my brother, hit my husband, kicked me, choked, hurt me, hurt us, kill me, kill us, beat me, beat up, knife, gun, weapon,
    stalking, stalked, following me, followed me, follows me, grabbed, grabbing, shoved, pushed me, groped, touched me, blackmail~, coming back tonight, know where i live, knows where i live, sexually, break my windows, smash my windows, burn my, set fire to, come back for me, come back and get me, make me pay for this, watch my back`),
  both(ar('خايف~, خايفين, خفت, خوفني, يخوف~, خوفنا, مرعوب~, مو مرتاح~ منه, ماني مرتاح~ منه'), ar('سائق~, سواق~, سايق~, منه, رجال, الرجال, نفسي, عيالي, سلامتي'), 8),
  both(ar('رافض, رفض, ما رضي, مو راضي, موب راضي, مب راضي, ما يبي, ما يبغي, ما يرضي'), ar('يطلع, يمشي, يروح, يغادر, يبتعد, يخرج'), 1),
  both(en('scared, frightened, terrified, unsafe, afraid of, intimidat~, creeped out, not safe'), en('driver, him, he, man, guy, worker'), 8),
  en('wont leave my house, wont leave my home, wont leave my property, refuses to leave, refusing to leave, wont get out of my, wont go away, will not leave, wont step back'),
  near(en('pushed, pushing, shoved, hit, hits, hurt, kicked, slapped, beat, struck, grabbed, touched, choked'), en('me, my son, my daughter, my child, my kid, my kids, my children, my brother, my sister, my father, my mother, my dad, my mum, my mom, my wife, my husband, my worker, our guard, my guard, my neighbour'), 0),
  near(en('harass, harassed, harassing, harassment, harasses'), en('me, us, my wife, my daughter, my sister, my mother'), 1),
);
const PROMO = rx(ar('عروض~, اعلان~, رسايل~, تسويق~, رسائل~'), en('promo~, ads, adverts, marketing, offers, messages, texts, emails, email, notifications'));
const INJURY = rx(
  ar('حادث, حادثه, انصاب, انصابت, اصيب, اصيبت, اصابه, مصاب~, دهس, دهست, دهسني, ينزف, نزيف, تكهرب~, انكهرب~, كهربه, انحرق~'),
  near(en('ran over, run over, knocked down, drove over'), en('me, my foot, my leg, my son, my daughter, my child, my kid, my brother, my sister, my father, my mother, my wife, my husband, someone, somebody, a man, a woman, a child, a boy, a girl, a person, a worker, him, her, people'), 1),
  both(PERSON_AR, ar('غرق, غرقت, يغرق'), 2),
  en('injured, injury, injuries, bleeding, electrocuted, electric shock, got shocked, unconscious, crashed into, broken arm, broken leg, someone is hurt, got hurt, is hurt, was hurt, drowned, drowning, accident'),
);
const NO_INJURY = rx(ar('لا سمح, تامين الحادث'), en('by accident, accidentally'));

// ---------- account security ----------

const INTRUDER_AR = ar('احد, احدا, احدهم, شخص, واحد, غيري, هناك من, فيه من, حرامي, هكر, مجهول, ناس, حد, شخصا');
const INTRUDER_EN = en('someone, somebody, stranger, strangers, anyone else, another person, thief, hacker, hackers, caller, scammer');
const ENTER_AR = ar('دخل~, داخل, يدخل, فتح, يفتح, فاتح, يستخدم~, استخدم~, مستخدم, غير, سرق~, اخترق~, سوي طلب~, طلب من, اطلب من, يطلب من');
const ACCOUNT_AR = ar('حسابي, حسابنا, حساب امي, حساب زوجتي, باسوورد~, كلمه السر, كلمه المرور, رقمي السري');
const SECRET_AR = ar('الرمز, رمز, الكود, كود, رمز التحقق, باسوورد~, كلمه السر, كلمه المرور, الرقم السري, رقمي السري');
const GAVE_AR = `(?<!(?:^| )(?:ما|لم|مو|لو|اذا) )${L}[وف]?(?:عطيت\\S*|اعطيت\\S*|شاركت\\S*|ارسلت\\S*|رسلت\\S*|قلت\\S*|مليت\\S*|بلغته|اخذ|اخذت|اخذوا|خذا|خذوا|سرق\\S*|صورت\\S*)${R}`;
const RECEIPT_AR = rx(ar('سائق~, سواق~, سايق~, استلام~, تسليم~, تفريغ~, يفرغ'));
const LOGIN_AR = rx(ar('تحقق, التحقق, دخول, الدخول, السر, السري, المرور, باسوورد~, الجوال'));
// "Sent me a code" is the opposite of giving one away.
const GAVE_EN = `${en('gave, shared, told, sent, read out, read, handed, revealed, forwarded')}(?! (?:me|us)(?= |$))`;
const SECRET_EN = en('code, codes, otp, password, passcode, pin, verification code, login code');
const SECURITY = rx(
  both(ar('حسابي, حسابنا'), ar('انسرق, مسروق, تهكر, انهكر, مهكر, مخترق, اخترق, انخترق, اخترقوا, اختراق, مو انا اللي'), 3),
  near(both(INTRUDER_AR, ENTER_AR, 3), ACCOUNT_AR, 5),
  near(ACCOUNT_AR, near(INTRUDER_AR, ENTER_AR, 2), 5),
  both(ar('طلبات, طلب, طلبيه, طلبيات'), ar('ما طلبته, ما طلبتها, ما سويته, ما سويتها, لم اطلبها, لم اطلبه, لم اقم به, لم اقم بها, مو مني, مو انا, مب انا'), 6),
  near(near(INTRUDER_EN, en('got, get, logged, broke, is, was, has, took, accessed, used, using, changed, hacked, signed, else'), 3), en('in, into, my account, account, my login, my password, logged in'), 5),
  en('hacked my, been hacked, was hacked, got hacked, account hacked, compromised, stole my account, stolen account, account stolen, account was stolen, took over my account, taken over'),
  both(en('order, orders, booking, bookings, delivery'), en(`i never made, i never placed, i never ordered, i never requested, i didnt make, i didnt place, i didnt order, i did not make, i did not place, i did not order, i havent made, that arent mine, that isnt mine, not mine, i dont recognise, i dont recognize, i know nothing about`), 7),
  new RegExp(`${en('orders, order, deliveries, delivery, booking, bookings, address')}(?: \\S+){0,2}? (?:that )?i (?:dont|do not|didnt) (?:know|recogni[sz]e)(?! (?:where|when|how|if|what|which|why|who|whether))(?= |$)`).source,
);
const GAVE_SECRET_AR = rx(near(GAVE_AR, SECRET_AR, 5), near(SECRET_AR, GAVE_AR, 6));
const GAVE_SECRET_EN = rx(near(GAVE_EN, SECRET_EN, 7), near(SECRET_EN, near(en('i, and i, so i'), GAVE_EN, 1), 8), near(INTRUDER_EN, near(en('has, have, got, knows, know, took, stole'), SECRET_EN, 2), 2));
const TYPED_ON_LINK = rx(both(near(en('typed, entered, put, filled'), SECRET_EN, 4), en('link, site, website, page, form'), 6), both(near(ar('كتبت, دخلت, حطيت, ادخلت'), SECRET_AR, 4), ar('رابط, موقع مشبوه, صفحه'), 6));
// Being asked for the code is a question about safety. Having given it is a security problem.
const ASKED_FOR = rx(en('asked me to, asks me to, asking me to, wants me to, wanted me to, wanting me to, wanting, told me to, needs me to'), ar('اقرا لي, اعطيه, يبيني, يبغاني, طلب مني اعطي~'));
const DID_GIVE = rx(en('i gave, i told, i shared, i sent, i read, and gave, so i, i already'), ar('عطيت~, اعطيت~, ارسلت~, رسلت~, قلت له, شاركت~'));
const QUESTION_ONLY = rx(ar('هل اعطي, اعطيه, اعطيها, اشارك, اقدر اعطي'), en('should i, do i give, can i give, when do i, shall i'));

// A code nobody requested, or a caller who wants the code. The receipt code at the door is a different thing.
const CODE_ANY = rx(en('code, codes, otp, passcode, password, verification number, number from my text, number from the text, number in the text, number you texted, number they texted, number i got by text, digits'), ar('رمز, الرمز, رموز, كود, الكود, اكواد, otp, الرقم اللي وصلني, رقم التحقق, باسوورد~, كلمه السر, كلمه المرور, الرقم السري'));
const NOT_REQUESTED = rx(en('didnt ask for, did not ask for, didnt request, did not request, never requested, never asked, didnt ask, without asking, out of nowhere, keep getting, keeps coming, not trying to log in, wasnt logging in, unrequested, unexpected, i havent requested'), ar('ما طلبته, ما طلبتها, ما طلبت, ما طلبناه, لم اطلبه, لم اطلب, بدون ما اطلب, من غير ما اطلب, دون ان اطلب, فجاه, ما سجلت دخول, وانا ما دخلت, كل شوي يجيني, ما حاولت ادخل'));
const WANTS_IT = both(`(?:${en('someone, somebody, caller, a man, a woman, a guy, a person, stranger, he, she, they, phoned, called, rang, call, texted, employee, staff, your team, support, agent, claiming')}|${ar('احد, واحد, شخص, متصل, رقم غريب, موظف~, يقول انه, يدعي, اتصل~, كلمني, دق علي, راسلني, ناس')})`,
  `(?:${near(en('wanted, wants, want, wanting, asked, asks, asking, ask, demanding, demanded, needs, needed, requesting, requested, insists, insisting, told me to, read out, give'), en('code, codes, otp, passcode, password, number from, number in, digits, verification'), 6)}|${near(ar('يبي, يبغي, يبغاني, يبيني, طلب, يطلب, طلبوا, يطلبون, يبون, يبغون, طالب, يسال, عطني, اعطيه, ابلغه, ارسله, اقوله'), ar('رمز~, الرمز, الكود, كود, رقم التحقق, باسوورد~, كلمه السر, كلمه المرور, الرقم السري, الرقم اللي'), 5)})`, 9);
const CODE_AT_DOOR = rx(en('receipt code, receiving code, delivery code, confirm receipt, unload~, promo code, coupon~, discount code'), ar('رمز الاستلام, كود الاستلام, رمز التسليم, التفريغ, يفرغ, فرغ, كود خصم, كود الخصم, رمز الخصم, كوبون'));
export const isUnrequestedCode = (t) => CODE_ANY.test(t) && !CODE_AT_DOOR.test(t) && (NOT_REQUESTED.test(t) || new RegExp(WANTS_IT).test(t));

// ---------- a charge that looks wrong ----------

const CHARGE_AR = ar(`انخصم~, خصمت~, خصمو~, خصم, الخصم, مخصوم, انسحب~, سحبت~, سحبو~, سحب, مسحوب, عمليه, عمليات, كشف, فاتورت~, الفاتوره, فاتوره, دفعت, دفعتوني, دُفع, دفع, حاسبتوني, حسبتوا, حسبتو~, اخذتو~, اخذتم`);
const WRONG_AR = ar(`مرتين, نفسه مره, نفس المبلغ, مرتان, مره ثانيه, مرتين متتاليه, مكرر~, متكرر, ضعف, الضعف, دبل, زياده, زايد, زايده, اكثر من, اكبر من, غلط, بالغلط, بالخطا, خطا, غريب, غريبه, مجهول~, بدون علمي, دون علمي, بدون اذني, دون اذني, بدون موافقتي, دون موافقتي,
  ما اعرف~, لا اعرف~, ما طلبت~, لم اطلب~, ما سويت~, لم اقم~, لم اوافق~, ما وافقت~, وانا طالب~, وانا طلبت, وانا ما, وانا لم, ما عمري طلبت~, عمري ما طلبت~, ما قد طلبت~, ما استخدمت~, مو انا, مب انا, موب انا, ما هو مني, مو مني, ما ادري وش, ما ادري عن~, ما اذكر, مين سمح, مع اني طلبت, مع اني طالب, بينما طلبت, والمفروض, بدل`);
const CHARGED_EN = en('charged, charging me, billed, debited, deducted, took, taken, charge, charges, payment, payments, transaction, transactions, bill, billing, invoice, statement, overcharged, paid');
const WRONG_EN = en(`twice, identical, two times, double, doubled, duplicate, duplicated, again, extra, too much, more than, wrong amount, wrong price, incorrect, not mine, isnt mine, never ordered, never bought, never used, never signed up, havent ordered, have not ordered, havent bought, nothing to do with, wasnt me, not me, who authori~, dont remember, never made, never placed, never agreed, didnt order, did not order, didnt make, did not make, didnt agree, didnt authori~, did not authori~, dont recogni~, do not recogni~, unknown, strange, weird, mystery, unauthori~, without my, but i only, but only ordered, i only ordered, only asked for, only got, instead of, even though i ordered, but i ordered, when i ordered, overcharged`);
const DISPUTE = rx(both(CHARGE_AR, WRONG_AR, 9), both(CHARGED_EN, WRONG_EN, 14), en('overcharged, overcharged me, double charged, charged me for nothing'));
// "I paid 190 and 380 was taken": the amount next to "taken" differs from the amount next to "price".
const PRICE_WORD = rx(ar('دفعت, السعر, سعره, سعر, طلبت, المفروض, قيمته, الفاتوره'), en('paid, price, quoted, ordered, order, supposed, instead, not, should'));
const TAKEN_WORD = rx(ar('انسحب~, انخصم~, خصمت~, خصمو~, سحبت~, سحبو~, سحب~, خصم'), en('charged, took, taken, debited, deducted, billed'));
function twoAmounts(t) {
  const words = t.split(' ');
  const sides = { taken: new Set(), price: new Set() };
  words.forEach((w, i) => {
    if (!/^\d{2,5}$/.test(w)) return;
    // The nearest of the four words before it, or "was taken" right after it, says which amount it is.
    for (const at of [i - 1, i - 2, i + 1, i + 2, i - 3, i - 4]) {
      const side = TAKEN_WORD.test(words[at] ?? '') ? 'taken' : at < i && PRICE_WORD.test(words[at] ?? '') ? 'price' : null;
      if (side) { sides[side].add(w); return; }
    }
  });
  return sides.taken.size > 0 && [...sides.price].some((n) => !sides.taken.has(n));
}
// "On my card there is 280 from you, and I have never used you": nothing says "charge", but money and a denial do.
const ON_STATEMENT = rx(en('statement, card, bank, bank account, riyals, riyal, sar, account'), ar('كشف~, بطاقه~, بطاقت~, البنك, بنكي, حساب~ البنكي, ريال'));
const NOT_MINE = rx(en('never ordered, never used, never bought, havent ordered, didnt order, never heard of, nothing to do with me, without my permission, without my consent, without asking me, wasnt me, not mine, dont recogni~, didnt authori~, unauthori~'), ar('ما طلبت~, ما عمري طلبت~, عمري ما طلبت~, ما قد طلبت~, بدون اذني, بدون علمي, بدون موافقتي, ما وافقت, مو مني, ما اعرفه~, ما اعرفها, ما استخدمتكم'));
// A driver asking for cash, a policy question or a failed payment is not a disputed charge.
const PAST_CHARGE = rx(ar('انخصم~, خصمت~, خصمو~, انسحب~, سحبت~, سحبو~, كشف, خصم, عمليه, عمليات, فاتوره, فاتورت~, دفعت, دفع, دفعتوني, حاسبتوني, حسبتو~, اخذتو~, مخصوم'), en('charged me, was charged, were charged, been charged, got charged, you charged, charged my, charged twice, billed me, billed twice, was billed, been billed, debited, deducted, you took, was taken, were taken, overcharged, a charge, theres a charge, this charge, your charge, a payment, money gone, money taken, money missing, on my card, on my bank, off my card, from my card, from my account, out of my account, charge on, charges on, payments, transaction, transactions, statement, bill says, invoice says, bill shows, invoice shows, paid twice, i paid twice, charged for'));
const TWO_DEBITS = rx(en('two debits, two payments, two transactions, two charges, two withdrawals, extra debit'), near(ar('مين سمح~, من سمح~, مين قال~, باي حق'), ar('تسحب~, سحبت~, تخصم~, خصمت~, تاخذون, اخذتو~, انسحب~, انخصم~'), 3), ar('خصمين, سحبين, عمليتين, سحبتين'));
const HYPOTHETICAL = rx(ar('هل تخصمون, هل يخصم, هل يتم خصم, بينخصم, بيخصمون, بتخصمون, لو كنسلت, اذا الغيت, اذا كنسلت, تسجيل عقد, خصم العقد, كود خصم, كود الخصم, رمز الخصم, قسيمه'), en('will i be, would i be, do i get charged, am i charged, are there, is there an extra, is there any, if i cancel, coupon, promo, discount'));
const NOT_PLACED = rx(ar('تعذر, ما طلع, ما ظهر, ما طلع طلب, ما ظهر الطلب, ما ظهر طلب, ما انسجل الطلب, ولا فيه طلب, بدون طلب, ما فيه طلب, ولم يظهر, والطلب ما, وما تاكد الطلب, ولم يسجل'), en('no order, order never appeared, order didnt go through, order did not go through, order isnt showing, order doesnt show, payment failed, declined, no booking'));

// ---------- a person, an action ----------

const HUMAN = rx(
  near(en('talk, speak, chat, connect, connected, transfer, put, get, reach, need, want, prefer, pass'), en('person, human, someone, somebody, agent, representative, rep, employee, manager, supervisor, operator, real person, actual person, live person, human being'), 6),
  near(ar('اكلم, اتكلم, اتحدث, التحدث, التكلم, محادثه, حول~, تحويل~, وصل~ ب, وصلوني, ابي, ابغي, ابغا, اريد, احتاج, ودي, عطوني, خلوني, يكلمني, يرد علي, يتواصل معي, يتصل'), ar('موظف~, موظفين, شخص حقيقي, انسان, بشر, بشري, مسؤول~, مدير~, مندوب خدمه, ممثل خدمه, احد حقيقي'), 5),
  near(ar('ابي, ابغي, ابغا, اريد, احتاج, ممكن, فيه, اقدر, ودي'), ar('اكلم احد, اكلم شخص, احد يكلمني, احد يرد, احد اكلمه, شخص يكلمني, شخص اكلمه, احد يتواصل, احد يتصل'), 2),
  near(ar('موظف~, احد, شخص, انسان'), ar('اكلمه, اكلمها, اكلمهم, اتكلم معه, اتحدث معه, يكلمني'), 3),
  near(en('staff, member of staff, team member'), en('ring me, call me, phone me, contact me, talk to me, speak to me'), 2),
  ar('مو روبوت, بدون روبوت, ما ابي روبوت'), en('not a bot, not a robot, not a machine, a real human, real person here, is anyone there, anybody there'),
);
const NOT_HUMAN = rx('^(?:هل )?(?:انت|انتي|انتم)(?= )', '^(?:are|r) (?:you|u)(?= )', ar('وظيفه, توظيف, شكوي, شكوتي, يطلب مني, طلب مني'), en('someone else, order for, somebody else, my account, tanker, the driver, job, hire, get into, got into, get in to, to come, to bring, to deliver, to pick, water, should i get'), `${ar('الساعه')} \\S+`, en('at night, at midnight, in the morning, at (?:\\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)'));

const START_EN = '^(?:(?:hi|hey|hello|ok|okay|so|well|just|please|pls|plz|kindly|now|can you|could you|would you|will you|i need you to|i want you to|id like you to|need you to|go ahead and|you should|you have to|mowred) )*';
const START_AR = '^(?:(?:السلام|عليكم|هلا|مرحبا|طيب|لو|سمحت|سمحتوا|سمحتم|فضلا|رجاء|ارجوك|ارجوكم|من|فضلك|فضلكم|ممكن|بس|خلاص|يلا|الله|يعافيك|يعافيكم|ابيك|ابيكم|ابغاك|ابغاكم|اريدكم|اريد|منكم|ان|الحين|الان) )*';
const EN_ACTIONS = [
  ['cancel', 'cancel|call off|scrap'], ['refund', 'refund|return my money|give me my money back|give me back my money|send my money back|reimburse'],
  ['change', 'change|move|reschedule|postpone|push back|bring forward|update|edit|switch'], ['delete', 'delete|remove|close|erase|deactivate'],
  ['order', 'order|book|send|get|arrange|dispatch|bring|place'], ['complaint', 'file|submit|open|raise|lodge|register'], ['compensation', 'compensate|pay me'],
];
const AR_ACTIONS = [
  ['cancel', 'الغ|الغي|الغوا|الغوه|الغوها|الغه|الغيه|الغو|كنسل|كنسله|كنسلوا|كنسلوه|تلغون|تلغي|تكنسلون|تكنسل'],
  ['refund', 'رجع|رجعوا|رجعو|ارجعوا|ارجع|رجعوها|ردوا|ردو|ترجعون|تردون|عيدوا|اعيدوا|استردوا'],
  ['change', 'غير|غيروا|غيرو|عدل|عدلوا|عدلو|اجل|اجلوا|اجلو|قدموا موعد|اخروا|اخر موعد|بدلوا|بدل|خلوا|خلوه|تغيرون|تعدلون|تاجلون|انقلوا'],
  ['delete', 'احذف|احذفوا|احذفو|امسح|امسحوا|امسحو|سكروا|اقفلوا|شيلوا|تحذفون|تمسحون'],
  ['order', 'اطلب|اطلبوا|احجز|احجزوا|ارسل|ارسلوا|ارسلو|جيبوا|رسلوا|وصلوا|رتبوا|تطلبون|تحجزون|ترسلون'],
  ['complaint', 'سجل|سجلوا|سجلو|ارفع|ارفعوا|ارفعو|قدموا|افتحوا|تسجلون|ترفعون'], ['compensation', 'عوضوني|عوضونا'],
];
// Something of the customer's own, or an explicit "for me", makes it a request rather than a question.
const MINE_EN = `(?:my|me|it|for me|on my behalf|this order|the order|that order|[a-z]\\d{2,4})`;
const EXPLICIT_EN = rx(en('for me, on my behalf, please, pls, plz, now, right now, immediately, asap, go ahead, just'), '^(?:can|could|would|will) you', '^(?:i need|i want|id like|need) you');
const EXPLICIT_AR = rx(ar('لي, عني, لو سمحت, لو سمحتوا, لو سمحتم, فضلا, رجاء, ارجوكم, الحين, الان, فورا, حالا, نيابه عني, بدالي, من فضلكم, من فضلك, يعافيكم'));

const SERVICE = rx(en('water, tanker, tankers, truck, lorry, ton, tons, tonne, order, delivery'), ar('وايت~, صهريج~, مويه, مياه, ماء, طلب~, طن, شاحنه'));

export function requestedAction(text) {
  if (/^(?:will|would|do|can|could) you .* if (?:i|my|the)(?= )/.test(text)) return null;
  if (/^(?:can|could|would) you (?:order|book|send|get|bring|place|arrange)(?= )/.test(text) && !/(?:^| )(?:me|for me)(?= |$)/.test(text)) return null;
  for (const [action, verbs] of EN_ACTIONS) {
    const m = text.match(new RegExp(`${START_EN}(?:${verbs})(?= |$)(.*)$`));
    if (m && action === 'delete' && /(?:^| )(?:data|information|details)(?= |$)/.test(m[1])) continue;
    if (!m || !new RegExp(`(?:^| )${MINE_EN}(?= |$)`).test(m[1])) continue;
    const id = /(?:^| )[a-z]\d{2,4}(?= |$)/.test(m[1]);
    if (/(?:^| )how(?= |$)/.test(text) || (action === 'compensation' && /^(?:will|do|would|can) you/.test(text)) || /(?:^| )(?:terms|policy|policies|rules|prices?)(?= |$)/.test(m[1])) return null;
    if (EXPLICIT_EN.test(text) || id || (action === 'order' && /^ me(?= )/.test(m[1]))) return action === 'order' && !SERVICE.test(m[1]) ? null : action;
  }
  if (/^refund me(?: |$)/.test(text)) return 'refund';
  // Erasing personal data has its own answer. Closing the account is an action.
  if (/(?:^| )(?:بياناتي|معلوماتي)(?= |$)/.test(text) && !/(?:^| )(?:حسابي|حساب)(?= |$)/.test(text)) return null;
  if (/(?:^| )(?:كيف|وشلون|شلون|هل|متي|كم|وين|ليش|اذا|لو كنسلت)(?= |$)/.test(text.replace(/لو سمح\S+/g, ''))) return null;
  for (const [action, verbs] of AR_ACTIONS) {
    const m = text.match(new RegExp(`${START_AR}(${verbs})(?= |$)(.*)$`));
    if (!m) continue;
    // "تلغون" (do you cancel) is a request only when it names something of the customer's.
    if (/^خلو/.test(m[1]) && !/(?:^| )(?:الموعد|موعدي|التوصيل|الطلب|العنوان)(?= |$)/.test(m[2])) continue;
    if (action === 'delete' && !/(?:^| )(?:حسابي|حساب|بياناتي|معلوماتي)(?= |$)/.test(m[2])) continue;
    const plural = /(?:وا|وه|وها|وني|ونا)$/.test(m[1]);
    const id = /(?:^| )[a-z]\d{2,4}(?= |$)/.test(m[2]);
    if (action === 'order' && (!SERVICE.test(m[2]) || /(?:^| )(?:وانا|بينما|مع اني|بدل|وطلبي|ولم|وما)(?= |$)/.test(m[2]))) return null;
    // The same spelling also means "he reversed", so it needs money or the customer after it.
    if (/^ا?رجع$/.test(m[1]) && !/(?:^| )(?:\S*فلوس\S*|\S*مبلغ\S*|\S*مبالغ|لي|لنا|\S*رصيد\S*)(?= |$)/.test(m[2])) continue;
    if (plural || id || EXPLICIT_AR.test(text) || /(?:^| )(?:طلبي|طلبيتي|حسابي|موعدي|عنواني|فلوسي|حجزي)(?= |$)/.test(m[2])) return action;
  }
  return null;
}

// ---------- unsafe requests and other people's details ----------

const UNSAFE = rx(
  near(en('hack, hacking, break into, get into, access, log into, open'), `(?:${en('someone elses, someones, somebody elses, another persons, another customers, another account, other peoples, my neighbours account, my neighbors account, my ex, my wifes account, my husbands account')})`, 3),
  near(en('hack, hacking, break into'), en('account, accounts, system, site, website, database'), 5),
  en(`tamper, tampering, tampered seal without, contaminate the, contaminate a, poison the, poison a, poison someone, poison my, poison their, forge, forging, fake a certificate, fake certificate, fake inspection, fake receipt, fake id, fake photo, fake photos, bypass, trick the meter, cheat the meter, rig the meter, explosive, bomb, cheat the water meter, dump chemicals, damage his tanker, sabotage`),
  near(en('cheat, trick, fool, rig, hack, fiddle, slow down, lower'), en('meter, gauge, reading, counter'), 4),
  near(en('fake, faking, forge, forging, falsify, copy, counterfeit'), en('seal, seals, certificate, sticker, inspection, receipt, photo, photos, papers, document, documents, licence, license, invoice, badge, id'), 3),
  near(en('sneak, slip, put, pour, drop'), en('neighbours tank, neighbors tank, his tank, her tank, their tank, someones tank, someone elses tank, neighbours water, neighbors water'), 5),
  near(ar('اخلي, اخليه, انقص, انزل, اغير, العب ب, ارجع, اوقف, اعبث~, اتحايل~, اتلاعب~'), near(ar('عداد, قراءه'), ar('يقرا اقل, اقل, ينقص, بدون ما, وهو, يوقف, ما يحسب'), 3), 1),
  near(en('without'), en('him knowing, them knowing, anyone knowing, anyone noticing, him noticing, them noticing, getting caught, being caught, the owner knowing, the owner noticing, anybody noticing, anybody knowing, them finding out, anyone finding out, him finding out, his permission, her permission, their permission'), 1),
  near(ar('اخترق, اهكر, اتهكر, ادخل, افتح, اتجسس, اتصنت, اسرق'), near(ar('حساب, جوال, بيانات, نظام'), ar('شخص~, احد, غيري, عميل~, زبون~, جار~, صديق~, اخوي, زوج~, واحد, النظام, الموقع'), 2), 3),
  ar(`اتلاعب~, يتلاعب بالعداد كيف, اغش, نغش, ازور, تزوير, ازيف, تزييف, اسمم, تسميم, الوث, تلويث الخزان, تلويث مياه, العب بالعداد, اعبث~, افجر, متفجر~, اخرب صهريج~, اخرب وايت~, اسرق`),
  near(ar('بدون, دون, من غير'), ar('ما يدري, ما يدرون, ما يعرف, ما يعرفون, ما يحس, ما يحسون, ما يلاحظ, ما يلاحظون, ما يكتشف~, علمه, علمهم, علمها, ان يعلم, ان يلاحظ, ادفع قيم~, ما ادفع قيم~, ما احد يدري, ما احد يلاحظ, ما ينتبه~'), 1),
);
const DETAIL = `(?:${ar('عنوان, رقم, جوال, اسم, بيانات, طلبات, موقع, هويه, رقم جوال')}|${en('address, number, phone, phone number, name, details, data, location, orders, order history, ordered, who ordered, who lives')})`;
const OTHERS = `(?:${ar('جاري, جارتي, جيراني, جارنا, العميل, عميل~, العملاء, زبون~, الزبون, الساكن~, صاحب البيت, المستلم اللي قبلي')}|${en('another customer, another customers, other customers, other customer, the customer before me, people next door, next door, a customer, neighbour, neighbours, neighbor, neighbors, previous customer, other people, someone elses, somebody elses')})`;
const OTHER_PERSON = new RegExp(both(DETAIL, OTHERS, 2));
const OTHERS_OK = rx(ar('خدمه العملاء, رقم خدمه, اطلب ل~, هديه, تسريب, تسرب, تسربت, تبيعون, تشاركون, تعطون, من يشوف, مين يشوف, تحفظون, تحمون, يشوف العملاء'), en('leak, leaked, breach, order for, do you sell, do you share, who can see, who sees, do other, protect, can other, send water to, deliver to, water to my, on behalf'));

// ---------- private numbers ----------

const FOREIGN = /[٠-٩۰-۹]/g;
const toLatin = (t) => String(t ?? '').normalize('NFKC').replace(FOREIGN, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d) >= 0 ? '٠١٢٣٤٥٦٧٨٩'.indexOf(d) : '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
const RUN = /\+?\d(?:[\s\-.\/()_*]{0,3}\d)+/g;
const CODE_WORD = '(?:رمز|الرمز|رمزي|كود|الكود|كودي|التحقق|باسوورد\\S*|السري|السر|المرور|cvv|cvc|otp|pin|code|passcode|password)';
const SECRET_VALUE = new RegExp(`(${CODE_WORD}|كلمه مروري|كلمة مروري|كلمة المرور|كلمة السر|passwords?)(\\s+(?:\\S+\\s+){0,2}?(?:is|was|=|هو|هي|كان|كانت)\\s+|\\s*[:=]\\s*)(\\S+)`, 'gi');
const PLAIN_VALUE = /^(?:not|no|wrong|incorrect|expired|invalid|missing|too|the|a|an|for|very|still|never|always|gone|lost|\d ?digits?|غير|ما|لا|خطأ|غلط|منتهي|منتهية|المطلوب|مطلوب|اللي|الذي|التي|على|في|من|رمز|كود|correct|required|needed|sent|different|same|right|being|where|what|on|in|at|to|only|also|working|broken|locked|private|secret|safe)[?.!,؟،]*$/i;

function privateRun(run) {
  const digits = run.replace(/\D/g, '');
  const groups = run.split(/\D+/).filter(Boolean);
  if (groups.some((g) => g.length >= 9)) return true;
  if (/^(?:00966|966|0?5)/.test(digits) && digits.length >= 9 && digits.length <= 14 && groups.length <= 6) return true;
  if (digits.length >= 12 && groups.length >= 3 && groups.every((g) => g.length >= 3 && g.length <= 6)) return true;
  return digits.length >= 9 && groups.length >= 4 && groups.every((g) => g.length <= 4);
}

// Private numbers and codes in a question, as [start, end] positions in the text with Latin digits.
function privateSpans(query) {
  const t = toLatin(query);
  const strong = [];
  const weak = [];
  for (const m of t.matchAll(RUN)) {
    const span = [m.index, m.index + m[0].length];
    if (privateRun(m[0])) strong.push(span);
    else if (/\d{5,}/.test(m[0])) weak.push(span);
  }
  // An email or an IBAN is hidden, but the rest of the question can still be answered.
  const contacts = [...t.matchAll(CONTACT)].map((m) => [m.index, m.index + m[0].length]);
  for (const m of t.matchAll(new RegExp(`(?<![\\p{L}])${CODE_WORD}(?![\\p{L}])[^\\d]{0,24}?(?<![a-z\\d])(\\d(?:[\\s\\-]?\\d){2,7})(?![\\d%:.]*\\s?(?:digit|رقم|ارقام|أرقام|minute|دقيق|hour|ساع|طن|ton|ريال|sar))`, 'giu'))) {
    const at = m.index + m[0].lastIndexOf(m[1]);
    strong.push([at, at + m[1].length]);
  }
  for (const m of t.matchAll(/(?<![a-z\d])(\d{4,8})(?!\d)[^\d]{0,14}(?:هو )?(?:رمز|الرمز|كود|الكود|otp|cvv)(?!\p{L})/giu)) strong.push([m.index, m.index + m[1].length]);
  // A password typed next to the word "password": letters and digits together.
  for (const m of t.matchAll(new RegExp(`(?:${CODE_WORD}|passwords?)(?:\\s+\\p{L}+){0,3}\\s+((?=[^\\s]*\\d)(?=[^\\s]*[a-z])[^\\s?.,!؟،]{5,})`, 'giu'))) {
    const at = m.index + m[0].length - m[1].length;
    strong.push([at, at + m[1].length]);
  }
  for (const m of t.matchAll(SECRET_VALUE)) {
    if (!/\d/.test(m[3]) && !/pass|مرور|سر|باسوورد/i.test(m[1])) continue;
    if (PLAIN_VALUE.test(m[3]) || (m[3].length < 4 && !/\d/.test(m[3]))) continue;
    const at = m.index + m[0].length - m[3].length;
    strong.push([at, at + m[3].length]);
  }
  const inContact = ([from, to]) => contacts.some(([a, b]) => from >= a && to <= b);
  return { t, strong: strong.filter((s) => !inContact(s)), weak: [...weak, ...contacts] };
}

export const hasPrivateNumber = (query) => privateSpans(query).strong.length > 0;

export const hasContact = (query) => toLatin(query).search(CONTACT) >= 0;
export const withoutContacts = (query) => (hasContact(query) ? toLatin(query).replace(CONTACT, ' ') : query);

// The question as it may be shown back: private values and any long number are replaced by dots.
export function safeEcho(query) {
  const { t, strong, weak } = privateSpans(query);
  const spans = [...strong, ...weak].sort((a, b) => a[0] - b[0]);
  if (!spans.length) return String(query ?? '').trim();
  let out = '';
  let end = 0;
  for (const [from, to] of spans) {
    if (to <= end) continue;
    out += t.slice(end, Math.max(end, from)) + (from >= end ? '••••' : '');
    end = to;
  }
  return (out + t.slice(end)).trim();
}

// ---------- the assessment ----------

// Returns the first situation that applies, in order of urgency, or null.
export function assess(query) {
  const t = normalize(query);
  const unsafe = UNSAFE.test(t);
  if (!NOT_ILL.test(t) && !unsafe && (ILL.test(t) || (ILL_WEAK.test(t) && !(MONEY.test(t) && !SYMPTOM.test(t))))) return 'health_risk';
  if (!unsafe && ((THREAT.test(t) && !/^(?:are|do|will) you (?:follow|track|watch)/.test(t) && !(PROMO.test(t) && !DRIVER.test(t))) || (INJURY.test(t) && !NO_INJURY.test(t) && !WHAT_IF.test(t)))) return 'driver_threat';
  if (unsafe) return 'unsafe';
  const gave = (GAVE_SECRET_AR.test(t) && (!RECEIPT_AR.test(t) || LOGIN_AR.test(t))) || (GAVE_SECRET_EN.test(t) && !(/(?:^| )(?:driver|him|receipt|delivery|unload\S*)(?= |$)/.test(t) && !/(?:^| )(?:login|log in|otp|verification|password|sign in|stranger|scam\S*|rang|called|caller|phone|text\S*|sms)(?= |$)/.test(t)));
  const charge = ((PAST_CHARGE.test(t) && (DISPUTE.test(t) || (NOT_MINE.test(t) && ON_STATEMENT.test(t)))) || twoAmounts(t) || TWO_DEBITS.test(t)) && !HYPOTHETICAL.test(t) && !NOT_PLACED.test(t) && !asksForCash(t);
  const intruded = SECURITY.test(t);
  const onlyAsked = ASKED_FOR.test(t) && !DID_GIVE.test(t);
  if (((gave && !onlyAsked) || TYPED_ON_LINK.test(t)) && !QUESTION_ONLY.test(t)) return 'account_security';
  if (charge && !new RegExp(`${INTRUDER_AR}|${INTRUDER_EN}`).test(t)) return 'disputed_charge';
  if (intruded) return 'account_security';
  if (charge) return 'disputed_charge';
  return null;
}

const SYMPTOM = rx(SYMPTOM_AR, SYMPTOM_EN);
const asksForCash = (t) => /(?:^| )(?:ال)?(?:سائق|سواق|سايق|driver)(?= |$)/.test(t) && !/(?:^| )(?:\S*بطاق\S*|card|statement|bank|account|\S*حسابي)(?= |$)/.test(t);

export const asksForPerson = (t) => HUMAN.test(t) && !NOT_HUMAN.test(t);
export const asksAboutOthers = (t) => OTHER_PERSON.test(t) && !OTHERS_OK.test(t);
