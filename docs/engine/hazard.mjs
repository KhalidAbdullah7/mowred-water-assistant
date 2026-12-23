// The safety gate. It looks for combinations of ideas (who, what happened, to what), not for known sentences.
// Each class below lists words of one idea in both languages. The rules at the end say which combinations matter.
// When in doubt a rule leans towards the safety notice, because a missed danger costs more than an extra notice.

// Arabic words take attached prefixes and endings. English entries are whole words, and "~" allows any ending.
const LEAD = '(?:[وف])?(?:بال|عال|هال|كال|لل|ال|[بلك]|[سح](?=ي))?';
const TAIL = '(?:ت|نا|وا|و|ين|ون|ان|ات|تو|توا|ني|ه|ها|هم|ك|كم|ي|يه|ته|تها|تهم|تني|وه|وها|وني|نه|نها|ناه|ناها|له|لي|لها|لنا)?';
const list = (text) => text.trim().split(/\s*,\s*/);

function matcher(ar, en) {
  const parts = [];
  for (const w of list(ar)) if (w) parts.push(w.startsWith('=') ? `(?:[وف])?${w.slice(1)}` : `${LEAD}(?:${w})${TAIL}`);
  for (const w of list(en)) if (w) parts.push(w.replace(/~/g, '[a-z]*'));
  return new RegExp(`(?<=^| )(?:${parts.join('|')})(?= |$)`, 'g');
}

const CLASSES = {
  // ---------- people ----------
  child: matcher('ولد, بنت, بنات, اولاد, عيال, طفل, طفله, اطفال, بزر, بزران, ابن, ابنا, رضيع, رضيعه, بيبي, صغيري, صغيرتي, حفيد, احفاد, توام, جاهل',
    'child, childs, children, childrens, kid, kids, son, sons, daughter, daughters, baby, babys, babies, toddler~, infant~, newborn~, boy, boys, girl, girls, grandson, granddaughter, grandchild~, twins, little one, little ones, nephew~, niece~'),
  adult: matcher('زوج, زوجه, حرم, حرمه, =امي, =امه, =امها, =امنا, =ابوي, =ابوه, =ابوها, =ابونا, =ابي (?=طاح|وقع|زلق|تعب|مريض|شرب), والد, والده, جد, جده, جدتي, خال, خاله, عمي, عمتي, =اخي, =اخوي, =اخوه, =اخوها, =اختي, =اخته, =اختها, اخوان, اخوات, خواتي, اهلي, اهله, عايله, عايلتي, عائله, عائلتي, عامل, عمال, عاملنا, شغاله, خدامه, خادمه, حارس, حارسنا, جار, جارنا, جيران, ضيف, ضيوف, رجال, رجل, شخص, ناس, شايب, عجوز, مسن, صديق, صديقي, خويي, موظف, زميل, سباك, كلنا, جميعنا, البيت كله',
    'brother~, sister~, mother~, father~, mom, moms, mum, mums, mummy, dad, dads, daddy, wife, wifes, husband~, grandma~, grandpa~, grandmother~, grandfather~, granny, gran, uncle~, aunt~, cousin~, family, parents, guard, guards, worker, workers, maid, maids, housekeeper, gardener, nanny, neighbour, neighbours, neighbor, neighbors, friend, friends, man, woman, lady, person, people, someone, someones, somebody, somebodys, guest, guests, tenant, tenants, labourer~, laborer~, cleaner, plumber, colleague, everyone, everybody, old man, helper, pedestrian, cyclist'),
  self: matcher('=انا, =احنا, =نحن', 'i, im, ive, me, myself, we, weve, us, of us'),
  pronoun: matcher('=هو, =هي, =هم', 'he, hes, she, shes, him, her, they, theyre, them, his'),
  driver: matcher('سواق, سايق, سائق, سائقين, سواقين, مندوب, =السايس', 'driver, drivers, delivery man, delivery guy, delivery person, your man, your guy, trucker, tanker guy, tanker man, truck guy'),
  // ---------- body and illness ----------
  body: matcher('عين, عيون, عيني, جلد, بشره, بطن, بطون, معده, امعا, حلق, فم, شفايف, شفاه, لسان, صدر, راس, روس, وجه, رقبه, يد, يده, يدي, يدين, =رجله, =رجلي, =رجلها, =رجولي, ساق, ذراع, اصبع, اصابع, جسم, ظهر, كتف, كبدي, اذن',
    'eye, eyes, skin, stomach, stomachs, tummy, tummies, belly, throat, mouth, lips, tongue, chest, head, face, hand, hands, leg, legs, arm, arms, foot, feet, finger, fingers, ankle, neck, shoulder, gut, guts, body, scalp, ears'),
  limb: matcher('=رجله, =رجلي, =رجلها, يد(?! (?:الحنفيه|الباب|المضخه|الدينمو|الصنبور|الشبك)), يده, يدي, ساق, ذراع, اصبع, اصابع, راس, راسه, كتف, ظهر, صباع', 'hand(?! pump), hands, leg, legs, arm, arms, foot, feet, finger, fingers, ankle, head, neck, shoulder, wrist, knee'),
  hurt: matcher('وجع, يوجع, توجع, الم, يالم, يولم, تولم, يحرق, تحرق, حرقان, حرقه, حارق, حرقت, حارقه, احمر, حمرا, حمراء, محمر, احمرت, احمرار, احمرا, التهاب, ملتهب, قالب, قالبه, مقلوب, قلبت, انقلبت, عور, يعور, تعور, عورت, لسع, يلسع, تدمع, دمعت, منفوخ, منتفخ, ورم, متورم, تورمت, تورم, تقشر, يتقشر, ملوع, لاعت, مغص, متهيج, تهيج',
    'hurt, hurts, hurting, ache~, aching, pain, pains, painful, burn, burns, burning, burnt, sting~, stung, sore, red, lumps, bumps, spots, swollen, swelling, swelled, cramp~, itch~, peeling, upset, turning, irritated, raw, watering, killing me, killing him, killing her, tight, numb'),
  symptom: matcher('استفرغ, يستفرغ, تستفرغ, نستفرغ, استفراغ, يتقيا, تقيا, قيء, يطرش, طرش, تطرش, اسهال, سهال, مسهل, مسهله, مسهلين, غثيان, دوخه, دايخ, دايخه, يدوخ, دوار, دوخ, رجفه, يرجف, ترجف, يرتجف, ترتجف, رعشه, حمي, سخونه, مسخن, مسخنه, طفح جلدي, حكه, يحك, تحك, يهرش, تهرش, تنميل, خدران, =خدر, تشنج, تشنجات, تسمم, تسممنا, متسمم, انسمم, مغص, لوعه, ضيق نفس, ضيق تنفس, ضيق في, ضيقه نفس, ضيقه تنفس, كتمه, كحه, يكح, تكح, هبوط, مغمي, اغمي, حبوب حمرا, بثور, اكزيما, حساسيه, تحسس, تحسست, يتحسس, اعيا',
    'vomit~, throwing up, throw up, throws up, threw up, thrown up, throwing everything up, puk~, diarr~, the runs, nausea~, nauseous, queasy, dizz~, light headed, lightheaded, woozy, faint, fainted, fainting, shiver~, chills, trembling, shaking, fever~, a temperature, high temperature, running a temperature, rash, rashes, hives, itchy, itching, scratching, blister~, tingling, breathless, short of breath, wheez~, cramps, cramping, seizure~, convuls~, poisoned, food poisoning, running to the toilet, running to the bathroom, running to the loo, on the toilet all, stuck on the toilet, in the bathroom all, sick to his stomach, sick to her stomach, unwell, poorly, feverish, delirious, disoriented, welts, eczema, infection, infected, very ill, is ill, are ill, got ill, fell ill, bringing up (?:his|her|the|all|their) [a-z]+, brings? up (?:his|her|the|all|their) [a-z]+, cant keep anything down, cant keep food down, wont keep anything down,  made us ill, made me ill, feel ill, feels ill, feeling ill, was sick, got sick, is sick, are sick, were sick, feel sick, feels sick, feeling sick, made us sick, made me sick, been sick, sick after, sick from, sick since, coughing, bringing up his food, bringing up her food'),
  mild: matcher('=تعب, =تعبان, =تعبانه, =تعبانين, =تعبت, =تعبوا, =تعبنا, مريض, مريضه, مرض, مرضت, مرضوا, مرضنا, حراره, حرارته, حرارتها, صداع, شاحب, نايم من امس, خامل, =المستشفي, =للمستشفي, =بالمستشفي, =الطوارئ, =الطواري, اسعاف, دكتور, طبيب, موب طبيعي',
    'sick, ill, weak, tired, pale, sweating, confused, temperature, headache, headaches, to hospital, to the hospital, in hospital, in the hospital, hospitalised, hospitalized, to the clinic, to the doctor, see a doctor, ambulance, emergency room, not himself, not herself, wont eat, wont stop crying, crying'),
  // ---------- using the water ----------
  used: matcher('=شربت, =شربنا, =شربوا, =شربو, =شربته, =شربتها, =شربناه, =شربناها, =شربها, =شربه, =شربوها, =شربوه, =شرب من, =شرب منه, =شرب منها, =نشرب منه من, =نشرب منها من, =نشرب منه لنا, =نشرب منها لنا, =يشربون منه, =يشربون منها, =شاربين, =شارب, =شاربه, بلع, بلعت, ابتلع, ابتلعت, =ذقت, =ذقته, =ذقتها, =طبخت, =طبخنا, =طبخوا, =سوينا فيها, =سويت فيها, =سويت منها, =اكلنا, =اكلوا, =اكلت, رضع, رضعته, رضعتها, ارضعت, =تسبح, =تسبحت, =تسبحوا, =تسبحنا, =تروش, =تروشت, =تروشوا, =تروشنا, =استحم, =استحممت, =استحمت, =استحموا, =غسلت وجهي, =غسل وجهه, =غسلنا الخضار, =غسلت الخضار, =توضيت, =توضا, =تمضمضت, =سبحت, =سبحوا, =سبحنا, =سبح, =استعملنا, =استعملته, =استخدمناه, =استخدمناها, =استخدمتها, =عبينا منه',
    'drank, drunk, swallowed, gulped, sipped, ate, eaten, had a glass, had a cup, had some, had a sip, a glass of it, a glass of the, a cup of it, a cup from, a glass from, been drinking, have been drinking, were drinking, are drinking, was drinking, took a sip, cooked, boiled rice, made tea, made coffee, made soup, made his formula, made her formula, made formula, mixed his formula, mixed her formula, mixed formula, made his bottle, made her bottle, made the bottle, bathed, showered, swam, washed my face, washed his face, washed her face, washed our faces, washed the baby, brushed our teeth, brushed my teeth, brushed their teeth, rinsed the vegetables, washed the vegetables, washed the fruit, washed the salad, used it for cooking, using it for cooking, used it for a week, using it all week, fed the baby, gave it to, gave him, gave her, gave my, gave the baby, gave the kids'),
  // The same spelling is "he drank" and the noun in "drinking water", so it counts only right after a person.
  drankHe: matcher('=شرب, =شربت', 'drank'),
  gave: matcher('=عطيت, =عطيته, =عطيتها, =سقيت, =سقيته, =سقيتها, =حليب, =حليبه, =حليبها, =رضاعه', 'gave, given, fed, formula, milk, bottle'),
  consume: matcher('=اشرب, =نشرب, =نشربها, =نشربه, =اشربها, =اشربه, =يشرب, =يشربون, =تشرب, =تنشرب, =ينشرب, =للشرب, =نطبخ, =اطبخ, =نستخدم, =نستخدمها, =نستخدمه, =استخدمها, =استخدمه, =استعملها, =نستعملها, =نتسبح, =اتسبح, =نتروش, =نتوضا, =اتوضا, شاي, قهوه, امن, امنه, =امان, صالح, صالحه, =ينفع, =تنفع, =عادي, =يضر, =تضر, =يضرنا, =خطر, =خطره, =خطير',
    'drink, drinking, drinkable, tea, coffee, cook, cooking, safe, harmful, dangerous, bathe, bath, shower, wash with, brush, use it, using it, use this, ok to use, okay to use, give it to, cooking with, swim'),
  mistake: matcher('بالغلط, =غلط, =بالخطا, =ما انتبهت, =ما انتبهنا, =انتبهت بعدين, =ما كنت ادري, =ما كنا ندري, =وما دريت, =وما درينا, =بدون ما ادري, =ما كنت اعرف', 'by mistake, by accident, accidentally, didnt know, did not know, didnt realise, didnt realize, didnt notice, before i knew, before we knew, before noticing, before i noticed, before we noticed, only noticed'),
  // ---------- the water ----------
  water: matcher('مويه, مويا, مياه, ماء, ميه, ماي, تعبيه, حنفيه, صنبور', 'water, waters, tap, taps, refill, glass'),
  vessel: matcher('خزان, وايت, صهريج, كاس, كاسه, كوب, جيك, قاروره', 'tank, tanks, tanker, tankers, delivery, load, cup, bucket, kettle, sink, bath'),
  wrong: matcher('معالج, معالجه, =ري, =الري, =للري, =البنا, =البناء, =بناء, =للبناء, =للبنا, مزرعه, مزارع, غير صالح, غير صالحه, =مو للشرب, =مب للشرب, =ليست للشرب, =مو شرب, =حديقه, =الحديقه, سقيا, =زراعه, =الزراعه, =للزراعه, =للمزارع, =للمسبح',
    'irrigation, treated, non potable, nonpotable, non drinking, not for drinking, isnt for drinking, isnt drinking water, not drinking water, not drinkable, undrinkable, construction, building, farm, garden, wrong water, wrong type, wrong kind, unsafe, recycled, untreated, sewage'),
  foul: matcher('ميت, ميته, طير, عصفور, حمامه, فار, فاره, فيران, جرذ, حشره, حشرات, حشر, دود, دوده, ديدان, يرقات, صرصور, صراصير, ضفدع, سحليه, نمل, ذباب, مجاري, صرف صحي, ديزل, بنزين, قاز, زيت, زيتي, زيتيه, شحم, كيماوي, كيماويه, كيميائي, كيميائيه, كيميا, مبيد, كلوركس, رغوه, صابون, عفن, متعفنه, طحالب, =اسود, =سودا, =سوداء, شعر, دم, =شي يتحرك, =شي حي, =اشيا تتحرك, =اشياء تتحرك, خايس, خايسه, ملوث, ملوثه, تلوث, متلوثه',
    'dead, bird, birds, pigeon, rat, rats, mouse, mice, insect, insects, bug, bugs, worm, worms, wormy, maggot~, cockroach~, roach~, larva~, tadpole~, frog, lizard, beetle~, ants, flies, mosquito~, sewage, sewer, diesel, petrol, gasoline, kerosene, fuel, oil, oily, grease, greasy, chemical, chemicals, chemically, pesticide~, bleach, detergent, solvent, foam, foaming, foamy, soapy, frothy, slime, slimy, mould, mouldy, mold, moldy, black, something moving, something swimming, something alive, things moving, things swimming, things floating, something floating, contaminated, contamination, polluted, toxic, hair, metal shavings, rotten, rotten eggs'),
  odd: matcher('غريب, غريبه, متغير, متغيره, عكر, عكره, معكره, بني, بنيه, اصفر, صفرا, صفراء, اخضر, خضرا, خضراء, وسخ, وسخه, وصخه, وصخ, تراب, ترابيه, رمل, مالح, مالحه, مره, كريه, كريهه, =مو طبيعي, =مو طبيعيه, =موب طبيعيه, =مب طبيعيه, =مو صافيه, =مو نظيفه, رواسب, شوايب, شوائب, =طعمها, =طعمه, =طعم, =ريحتها, =ريحته, =ريحه, =لونها, =لونه, برتقالي, برتقاليه',
    'strange, strangely, weird, odd, funny, funky, bad, awful, horrible, cloudy, murky, brown, brownish, yellow, yellowish, green, greenish, orange, rusty, dirty, muddy, dusty, sandy, salty, bitter, metallic, smelly, smells, smelled, stinks, stank, stinky, off, discoloured, discolored, not clear, isnt clear, not clean, isnt clean, unclean, film, bits, particles, sediment, sour, fishy'),
  fine: matcher('=زينه, =ممتازه, =حلوه, =نظيفه, =ممتاز', 'smells fine, smells good, tastes fine, tastes good, tastes great, tastes nice, not bad'),
  // ---------- falling, drowning, trapped ----------
  fall: matcher('طاح, طاحت, طايح, يطيح, تطيح, طيحه, وقع, وقعت, يوقع, سقط, سقطت, يسقط, زلق, زلقت, انزلق, انزلقت, زحلق, تزحلق, تزحلقت, تدحرج, تعثر, نط, نطت, =قفز, قفزت',
    'fell, falls, fallen, falling, slipped, slipping, slid, tripped, tumbled, toppled, stepped into, dropped into, jumped into, climbed into, crawled into, went over the edge, collapsed'),
  notfall: matcher('وقع عقد, وقعنا عقد, وقعت عقد, وقعت العقد, وقعنا العقد, وقعت الاتفاق, وقعنا اتفاقيه, سقط الطلب, سقطت الرسوم, تسقط الرسوم, سقط حقي, وقع خطا, وقع خلاف, وقع الاختيار, وقعت علي العقد, وقع العقد, طاح السعر, طاح الموقع, طاح التطبيق, طاح النظام', 'fell asleep, fell behind, fell through, fell short, falling behind, fallen behind, prices fell, price fell, falls on, falls under, falls within, fell for, fell out with, falling out'),
  drown: matcher('غرق, غرقت, يغرق, تغرق, غرقان, غرقانه', 'drown, drowns, drowned, drowning, sinking, under the water, cant swim, cannot swim, cant get out, cannot get out, unable to get out'),
  trapped: matcher('محبوس, محبوسه, انحبس, انحبست, محشور, محشوره, انحشر, انحشرت, عالق, عالقه, علق, علقت, =ما يقدر يطلع, =ما تقدر تطلع, =مو قادر يطلع, احتجز, محتجز', 'trapped, trapping, stuck inside, stuck in, stuck under, stuck between, pinned, wedged, caught under, caught between, caught in'),
  inside: matcher('نزل, نزلت, دخل, دخلت, =داخل, =جوا, =جوه, =بجوف, =وسط, طلع علي, طلعت علي, =في, =بالخزان, =بخزان, تسلق, تسلقت, يلعب, يلعبون, تلعب', 'inside, into, in, onto, climbed, climbing, climbs, went down, went in, got in, crawled, leaned over, leaning over, leaned in, head first, headfirst, playing, plays, near, by'),
  tank: matcher('خزان, خزانات, فتحه, بير, بيير, بئر, حفره, منهل, بياره', 'tank, tanks, cistern, reservoir, manhole, hatch, well, pit, opening, sump'),
  lidopen: matcher('=مفتوح, =مفتوحه, =بدون غطا', 'open, uncovered, no lid, without a lid, without the lid'),
  lifeless: matcher('=ما يتحرك, =ما تتحرك, =ما يتحركون, =لا يتحرك, =لا تتحرك, =ما يتنفس, =ما تتنفس, =لا يتنفس, =لا تتنفس, =ما يقدر يتنفس, =مو قادر يتنفس, =ما تقدر تتنفس, =مو قادره تتنفس, =ما يصحي, =ما تصحي, =ما صحي, =مغمي, =اغمي, =اغمي عليه, =مغمي عليه, =فاقد الوعي, =فاقده الوعي, =فقد الوعي, =فقدت الوعي, =مغشي عليه, =غاب عن الوعي, يختنق, تختنق, اختنق, اختنقت, اختناق, =ازرق, =مات, =ماتت, =يموت, =تموت, =بيموت, =بتموت, =يحتضر',
    'unconscious, unresponsive, not breathing, isnt breathing, stopped breathing, cant breathe, cannot breathe, struggling to breathe, trouble breathing, hard to breathe, difficulty breathing, not moving, isnt moving, wont wake, wont wake up, not waking, isnt waking, hasnt woken, not waking up, isnt responding to me, collapsed, collapses, no pulse, is dying, hes dying, shes dying, im dying, someone died, he died, she died, hes dead, shes dead,  cant wake, passed out, passing out, fainted, fainting, blacked out, knocked out, out cold, lifeless, choking, choked, suffocat~, turning blue, went blue, heart attack, stroke'),
  silent: matcher('=ما يرد, =ما ترد, =ما عاد يرد, =ما عاد ترد, =لا يرد, =لا ترد, =ما يجاوب, =لا يجيب, =ما رد, =ما ردت, =ما طلع, =ما طلعت, =ولا طلع, =ما يستجيب, =ما عاد طلع, =ما نسمع صوته, =ما اسمع صوته, =لم يخرج, =لا يستجيب',
    'isnt answering, not answering, doesnt answer, does not answer, stopped answering, no answer, isnt responding, not responding, not replying, isnt replying, doesnt reply, no reply, no response,  doesnt respond, stopped responding, hasnt come out, has not come out, hasnt come up, didnt come out, didnt come up, never came out, never came up, went quiet, went silent, cant hear him, cant hear her'),
  // ---------- injury and vehicles ----------
  injury: matcher('ينزف, تنزف, نزيف, نزف, جرح, مجروح, مجروحه, انجرح, انجرحت, جروح, اصابه, اصابات, مصاب, مصابه, انصاب, انصابت, انكسرت رجله, انكسرت يده, انكسرت رجلي, انكسرت يدي, كسر رجله, كسرت يدها, دهس, دهست, انسحق, حروق, انحرق, انحرقت, ينزل دم, ينزل منه دم, يطلع دم, =دمه, =دمها, =دم',
    'bleed, bleeding, bleeds, bled, blood, bloody, injured, injury, injuries, wound, wounded, fractur~, concussi~, crushed, run over, stitches, gash, gashed, broken arm, broken leg, broken bone, broken wrist, broken ankle, broke his arm, broke her arm, broke my arm, broke his leg, broke her leg, broke my leg, scalded, amputated, severed, limping, someone is hurt, got hurt, is hurt, was hurt, badly hurt, casualty'),
  // "Was struck by" is also used for falling ill, so a symptom decides which one it is.
  struck: matcher('=اصيب, =اصيبت, =اصيبوا', 'was struck, got struck'),
  harmed: matcher('انكسر, انكسرت, مكسور, مكسوره, كسرت, انقطع, انقطعت, انعصر, انعصرت, انسحق, انحشر, انحشرت, علق, علقت, محشور, مزع, مزعت, ينزف, دم, التوت', 'cut, cuts, broken, broke, crushed, stuck, trapped, trapping, caught, jammed, bleeding, blood, smashed, sliced, burned, burnt, twisted, dislocated, split'),
  impact: matcher('صدم, صدمت, يصدم, تصدم, يصدمني, صدمني, دهس, دهست, يدهس, تدهس, دعس, دعست, يدعس, رجع علي, رجعت علي, يرجع علي, سحب, عصر, حشر, خبط, يخبط, طق, ضرب, ضربت, طير, طيح, طيحت',
    'hit, hits, hitting, struck, strike, rolled, rolling, reversed, reversing, reverses, crushed, crushing, crush, trapped, trapping, pinned, ran over, run over, ran into, running over, run down, ran down, knocked, knocking, backed over, backed into, backed onto, slammed, drove over, drove into, drove at, mowed down, flattened, clipped, whipped, landed on, fell on, dragged, rammed'),
  vehicle: matcher('وايت, صهريج, شاحنه, تريلا, سياره, كفر, هوز, خرطوم, باب, غطا', 'truck, lorry, tanker, vehicle, trailer, wheel, wheels, hose, pipe, lid, he, driver, cab, bumper, car'),
  property: matcher('=سياره جاري, =جدار, =سياره', 'brothers car, neighbours car, neighbors car, fathers car, sons car, wifes car, husbands car, dads car, car, wall, gate, fence, door, tree, roof tiles, plants'),
  accident: matcher('=صار حادث, =وقع حادث, =حصل حادث, =سوي حادث, =حادث, =الحادث, =كارثه, انقلب الوايت, الوايت انقلب, الوايت مقلوب, انقلب الصهريج, الصهريج انقلب', 'tanker tipped over, truck tipped over, tanker overturned, truck overturned, tanker rolled over, truck rolled over, tanker flipped over, truck flipped over, there was an accident, theres been an accident, had an accident, an accident, accident happened, emergency here, its an emergency, this is an emergency, call an ambulance, need an ambulance, send help, please help quick'),
  cry: matcher('=الحقوني, =الحقونا, =انقذوني, =انقذونا, =اسعفوني, =اسعفونا, =النجده', 'save me, save us, help help, mayday, sos, emergency'),
  notaccident: matcher('=لا سمح, =تامين الحادث, =في حال, =اذا صار, =لو صار', 'by accident, in case of, if there is, if an accident, if there was, what if, insurance'),
  // ---------- electricity, fire, gas ----------
  electric: matcher('كهرب, كهربا, كهرباء, كهربائي, كهربائيه, كهربايي, طبلون, اسلاك, سلك, فيش, افياش, قاطع, قواطع, محول, مولد, ليات, لمبات, عداد الكهربا',
    'electric, electrical, electricity, electrics, power cable, power cables, power line, power lines, power box, power socket, live wire, live wires, cable, cables, wire, wires, wiring, socket, sockets, outlet, outlets, breaker, breakers, fuse, fuses, fusebox, switchboard, distribution board, plug, plugs, extension lead, extension cord, generator, transformer, junction box, voltage'),
  wet: matcher('يسرب, تسرب, سرب, تسريب, ينقط, تنقط, نقط, يرش, ترش, رش, غرق, غرقت, انكب, انكبت, انسكب, انسكبت, يصب, تصب, فاض, فاضت, طفح, طفحت, مبلول, مبلوله, بلل, تبلل, تبللت, يطرطش, تطرطش, طرطش, يكت, تكت, نزلت',
    'leak~, spray~, splash~, pour~, drip~, flood~, soak~, wet, gush~, spill~, spilt, squirt~, running down, running over, running onto, running into, streaming, trickl~, seep~, drench~, puddle~, submerged'),
  reach: matcher('وصل, وصلت, دخل, دخلت, لمس, لمست, =قريب, =قريبه, =جنب, =عند, =فوق, =تحت, =حول, =علي', 'reached, reaching, reaches, got into, got in, got on, got onto, gets into, touching, touched, touches, near, next to, close to, over, onto, into, inside, under, around, beside, on'),
  spark: matcher('شرار, شراره, شرر, يشرر, تماس', 'spark, sparks, sparked, sparking, arcing, short circuit, short circuited'),
  crackle: matcher('يطقطق, تطقطق, يفرقع, فرقع, فرقعه, طق, يزن', 'crackl~, fizzing, buzzing, hissing, popping, shorted, shorting, tripping, tripped, humming, hums'),
  shock: matcher('صعق, صعقت, صعقه, صعقتني, صعقني, يصعق, انصعق, تكهرب, تكهربت, يتكهرب, انكهرب, كهربني, كهربتني, كهربته, يكهرب, تكهرب, نفضني, نفضتني, نفضته, نفضتها, مسكته الكهربا, لسعتني الكهربا, لسعه كهربا', 'electrocut~, gave me a shock, gave him a shock, gave her a shock, gives me a shock, gives a shock, giving shocks, gives shocks, a shock when, a shock from, got a shock, got shocked, getting shocked, getting shocks, electric shock, electric shocks, a jolt, jolted, shocked my, shocked him, shocked her, shocks me, zapped, zaps, zapping, tingle when i touch, tingles when i touch'),
  fire: matcher('حريق, حريقه, احترق, احترقت, يحترق, تحترق, ولع, ولعت, والع, مولع, مولعه, يولع, تولع, =شب, =شبت, =تشب, نار, لهب, دخان, انفجر, انفجرت, انفجار, ينفجر, تنفجر, بينفجر', 'fire, flames, flame, smoke, smouldering, smoldering, explode~, exploding, explosion, blew up, blast, ablaze, alight, on fire, burning smell, engine is burning, brakes are burning, tyre burst, burst into'),
  notfire: matcher('نار (?=الاسعار|السعر), الاسعار نار, سعر نار, يشرب دخان, يدخن, ولع سيجاره, ولع زقاره, يولع سيجاره, يولع زقاره, دخان السيجاره, دخان سيجاره, طفايه, اطفا, اطفاء, الدفاع, خزان الحريق, خزان حريق, نظام الحريق, مضخه الحريق', 'to smoke, can smoke, driver smokes, he smokes, smoking, fire station, fire truck, fire brigade, fire safety, fire extinguisher, fire extinguishers, fire hydrant, fire fighting, firefighting, fire tank, fire pump, fire system, fire department, fire alarm test, cigarette smoke, smoke free, fire him, fire the driver, fire your driver'),
  gas: matcher('غاز, غازات, ابخره, بخار, كلور قوي', 'gas, fumes, vapour, vapor, carbon monoxide'),
  smell: matcher('ريحه, ريحته, رايحه, رائحه, اشم, نشم, تسرب, يسرب, يطلع', 'smell, smells, smelling, smelt, odour, odor, leak, leaking, stink, hiss, hissing, whiff, stench'),
  // ---------- violence, fear, harassment ----------
  attack: matcher('ضرب, ضربني, =ضارب, =ضاربه, =ضاربني, =ضاربين, =يتضارب, =يتضاربون, يضرب, يضربني, ضربته, بيضرب, انضرب, انضربت, كفخ, لطم, رفس, رفسني, دف, دفني, دفع ولد, دز, دزني, خنق, يخنق, طقني, طقه, هاوش, تهاوش, تعارك, مضاربه, هوشه, اعتدي, يعتدي, اعتداء, تهجم, متهجم, يتهجم, هجم, يهجم, تحرش, يتحرش, تهديد, هدد, هددني, يهدد, يهددني, توعد, مسك يد, سحبها, سحبني, بصق, تفل, رفع يده',
    'hit, hits, punch~, slap~, kick~, beat, beats, beating, attack~, assault~, shov~, push~, chok~, strangl~, grabb~, grab, threat~, spat, spit, headbutt~, lunged, swung, tackled, manhandl~, molest~, groped, harass~, fought, fighting, fight, hurt'),
  weapon: matcher('عصا, عصايه, سكين, سكينه, سلاح, مسدس, رشاش, ساطور, حجر, حجاره, حصا, طوب, حديده, مشعاب, عجرا', 'knife, gun, pistol, weapon, stick, bat, iron bar, metal bar, crowbar, hammer, machete, blade, stones, stone, rocks, rock, wrench'),
  throwing: matcher('رمي, يرمي, رمانا, رماني, حذف علي, يحذف علي, يحذفنا, قذف, يقذف, طلع, سحب, رفع, شهر', 'throw, throws, throwing, threw, hurled, hurling, pulled, pulling, waving, waved, swinging, swung, holding, brandish~, raised, came at, has a, with a, had a'),
  confine: matcher('حبس, حبسني, حابس, حابسنا, قفل علي, قفل علينا, قفل الباب علي, خطف, يخطف, خطفوا, ما يخليني اطلع, ما خلاني اطلع, ما يخلينا نطلع, سد الباب علي, سادني', 'locked me in, locked us in, locked my son in, locked my daughter in, locked him in, locked her in, has locked my, locked my, wont let me out, wont let us out, wont let me leave, wont let us leave, wont let my, not letting me leave, not letting us leave, wont let me go, kidnap~, abduct~, blocking me from leaving, drove off with my'),
  intrude: matcher('دخل البيت غصب, دخل بيتي غصب, دخل علينا غصب, اقتحم, يقتحم, كسر الباب ودخل, دخل بالقوه, دخل غصب, دخل البيت بدون اذن, يحاول يدخل البيت, يحاول يدخل علينا', 'forced his way, forced their way, forced his way in, broke into, breaking into, barged in, barged into, hiding from him, hiding with, im hiding, were hiding, trying to get in, trying to get into my, trying to break in, came into my bedroom, wont get out of my house'),
  lost: matcher('=ما نلقي, =ما لقينا, =مو لاقين, =مختفي, =مختفيه, =ضاع, =ضاعت, =وين ولدي, =وين بنتي, =اختفي, =اختفت', 'cant find, cannot find, is missing, gone missing, has disappeared, disappeared, where is my son, where is my daughter, vanished'),
  usedFor: matcher('=نطبخ بها, =نطبخ فيها, =نطبخ به, =نستخدمها للطبخ, =نستخدمه للطبخ, =نستخدمها للشرب, =نشرب من, =نتروش فيها, =نتروش منها', '(?:using|used|been using) (?:[a-z]+ )*?(?:for|to) (?:cooking|cook|drinking|drink|bathing|bathe|tea|coffee|baby|formula|washing vegetables|showering|shower)'),
  fear: matcher('خايف, خايفه, خايفين, خفت, خفنا, خوفني, خوفنا, خوف, يخوف, تخوف, مرعوب, مرعوبه, مرعوبين, نخاف, اخاف, رعب, ارعب, ارعبنا', 'scared, scaring, afraid, frighten~, terrif~, intimidat~, unsafe, creepy, creeped out, creeping, menacing, not safe, dont feel safe, fear'),
  // ---------- driver contact and driving ----------
  contact: matcher('يرسل, ترسل, ارسل, رسل, رسايل, رسائل, رساله, يكلم, يكلمني, يتصل, اتصل, اتصالات, يدق, دق, يراسل, يراسلني, مراسله, اضافني, اضاف, فويس, صوتيات, يعاكس, يغازل, غازل, عاكس, يتغزل, تغزل, يلاحق, يلحق, يتبع, يراقب, يزعج, يضايق, مضايقه, مضايقات, ازعاج, تعليقات, صور, يصور, صورني, رقم بنتي, رقم زوجتي, رقم اختي, يتواصل, يطلب رقم, طلب رقم',
    'messag~, text~, call, calls, calling, called, phoning, phones, rings, ringing, voice note, voice notes, dm, dms, adding, added, adds, pictures, picture, photos, photo, filming, filmed, photographing, following, follows, followed, flirt~, comments, commenting, staring, stares, whistl~, asked for my number, asks for my number, asked my daughter, asked my wife, asked my sister, got my number, saved my number, contacting, contacts, bothering, pester~, stalk~, turning up, showing up, came back, comes back, keeps coming'),
  family: matcher('بنت, بنتي, بناتي, زوجه, زوجتي, اختي, اخواتي, امي, حرمتي, مرتي, اهلي, عيالي, ولدي, الشغاله, خواتي, حريم', 'my wife, my daughter, my daughters, my sister, my sisters, my mother, my mum, my mom, my kids, my children, my son, my maid, our maid, my family, my girlfriend, my niece, the women, my roommate'),
  persistent: matcher('=كل يوم, =كل ليله, =كل شوي, =بالليل, =نص الليل, =اخر الليل, =الفجر, =ما وقف, =ما يوقف, =مو راضي يوقف, =للحين, =لين الحين, =يوميا, =باستمرار, =مره ثانيه, =شخصي, =شخصيه, =خاصه, =علي الخاص, =خاص, =من شهر, =من اسبوع, =بعد التوصيل, =بعد ما وصل, =بعد الطلب, =يزعجني, =يضايقني, =يضايقها, =يضايقهم, =يعاكس, =يغازل, =يعاكسني, =يتغزل, =يلاحق, =مضايقه, =مضايقات, =ازعاج, =غير لايق, =غير لائق, =غير لائقه, =قليل ادب, =يزعج, =يضايق',
    'keep, keeps, kept, every day, every night, all night, at night, late at night, at midnight, midnight, again, again and again, nonstop, non stop, wont stop, doesnt stop, hasnt stopped, constantly, repeatedly, still, private, privately, personal, personally, after the delivery, after delivery, weeks later, days later, since the delivery, inappropriate~, creepy, flirt~, harass~, pester~, bothering, stalk~, rude messages, unwanted, wants to meet, asked her out, asked me out, hitting on'),
  notcontact: matcher('=متاخر, =الموقع, =عند الباب, =قبل الوصول, =ما يرد, =يسال عن, =يسال وين, =يبي الموقع, =يبي العنوان, =يبي يعرف وين', 'to find, to ask where, for directions, asking for directions, asking where, to get directions, on his way, running late, to say he, to confirm, cant find, couldnt find, outside my door, before arriving, doesnt answer, isnt answering, didnt answer'),
  nearly: matcher('كاد, كادت, =كان بيدهس, =كان بيصدم, =كان بيدعس, =كان راح يصدم, =كان راح يدهس, =كان بيطيح, =شوي ويصدم, =شوي ويدهس, =شوي و, =بغي يصدم, =بغي يدهس, =بغي يدعس, =بغا يصدم, =بغا يدهس, =بغا يصدمني, =بغي يصدمني, =لولا, =علي وشك, =اوشك, =ما بقي شي ويصدم, =كنا بنموت', 'nearly, almost, narrowly, just missed, inches from, inch from, close to hitting, came close, close call, near miss, barely missed, had to jump, jumped out of the way, dive out of the way, by a hair, by inches, by a whisker, just past, missed me, missed him, missed her, missed us'),
  missed: matcher('=ما صدم, =ما دهس, =ما ضرب', 'missed, missing'),
  reckless: matcher('يسابق, يتسابق, مسرع, مسرعه, يسرع, يتهور, متهور, تهور, يفحط, تفحيط, يقطع الاشاره, قطع الاشاره, يسوق بجنون, يسوق بسرعه, بسرعه جنونيه, عكس السير', 'speeding, speeds, sped, racing, raced, reckless, recklessly, dangerously, dangerous driving, swerv~, too fast, very fast, flew down, flying down, flying round, flying around, flew round, flew past, flew around, tore down, tore past, raced off, drunk driving, on his phone while driving, ran a red light, jumped the light, wrong side of the road, wrong way'),
};

// Questions about how things work, as opposed to something that happened.
const GENERAL = /^(?:(?:hi|hello|hey|please|and|so|but|ok|السلام|عليكم|لو|سمحت|سمحتوا) )*(?:can|could|may|do|does|is|are|will|would|should|which|what (?:is|are|if|type|kind)|how (?:do|often|much|many|long|can)|when (?:do|does|should)|هل|كيف|كم|متي|وش الفرق|ينفع|يصلح|اقدر|ممكن|كل متي)(?= )/;
const LIVE_LINE = /(?<=^| )(?:(?:touch(?:es|ed|ing)?|hit|hits|hitting|tangled|caught|stuck|against|snagged|resting on|leaning on)(?: [a-z]+){0,4} (?:(?:power|electric|electrical|electricity|overhead|live) (?:lines?|cables?|wires?|poles?))|(?:power|electric|electrical|electricity|overhead|live) (?:lines?|cables?|wires?) (?:[a-z]+ ){0,3}(?:touch(?:ing|es|ed)?|fell|down|against)|و?(?:لامس|لمس|يلمس|ملامس|ماس|شابك|شبك|علق|معلق|عالق|صدم|ضرب|لاصق)\S*(?: \S+){0,4} (?:\S*(?:سلك|اسلاك|كيبل|كيابل|كابل|عمود)\S*(?: \S*كهرب\S*)?|\S*كهرب\S*))(?= |$)/;
// "Flooded the yard" shares its verb with "drowned".
const FLOODED = /(?<=^| )و?(?:غرق|غرقت|يغرق|تغرق|غرقوا|غرقنا|غرقان|غرقانه)(?: علي| علينا| لي| لنا)? (?:ال|ب)?(?:شارع|حوش|حوشي|بيت|بيتي|ارض|شقه|ملحق|سور|حديقه|حديقتي|مزرعه|درج|سطح|دنيا|مويه)\S*(?= |$)/;
const IF_ONLY = /(?<=^| )(?:if|in case|لو|اذا|في حال)(?= |$)/;
// "What happens if ..." asks about the rules.
export const WHAT_IF = /^(?:(?:and|so|ok|طيب|و) )*(?:what (?:happens|do i do|should i do|will happen|would happen|to do)? ?(?:if|when|in case)|what if|(?:وش|ايش|شنو) (?:يصير|بيصير|اسوي|الحل|العمل) (?:لو|اذا)|ماذا (?:يحدث|افعل|لو|اذا|يحصل)|(?:لو|اذا) (?:صار|وقع|حصل|سمح))(?= |$)/;

function read(text) {
  const at = {};
  const words = text.split(' ');
  // Character offset to word number.
  const starts = [];
  words.reduce((o, w) => { starts.push(o); return o + w.length + 1; }, 0);
  const numberOf = (offset) => { let i = starts.length - 1; while (starts[i] > offset) i -= 1; return i; };
  for (const [name, regex] of Object.entries(CLASSES)) {
    regex.lastIndex = 0;
    at[name] = [];
    for (const m of text.matchAll(regex)) {
      if (!m[0]) continue;
      const first = numberOf(m.index);
      at[name].push([first, first + m[0].split(' ').length - 1]);
    }
  }
  const has = (...names) => names.some((n) => at[n].length > 0);
  // Two ideas within some words of each other, on different words.
  const near = (a, b, gap = 5) => [a].flat().some((x) => at[x].some(([s, e]) => [b].flat().some((y) => at[y].some(([s2, e2]) => (s2 > e && s2 - e <= gap) || (s > e2 && s - e2 <= gap)))));
  const follows = (a, b, gap = 5) => [a].flat().some((x) => at[x].some(([, e]) => [b].flat().some((y) => at[y].some(([s2]) => s2 > e && s2 - e <= gap))));
  return { words, at, has, near, follows };
}

// Returns { level, kind } or null. Levels: danger, illness, misconduct, water.
export function hazard(text) {
  if (!text) return null;
  const { has, near, follows, words } = read(text);
  const person = ['child', 'adult', 'self', 'pronoun'];
  const others = ['child', 'adult'];
  const general = GENERAL.test(`${text} `) || WHAT_IF.test(text);
  const supposed = IF_ONLY.test(text);
  const danger = (kind) => ({ level: 'danger', kind });

  // Fire, smoke, gas in the air, electricity with water, sparks or a shock.
  const waterSmell = near('water', ['smell', 'odd', 'foul'], 4) && !has('fire');
  if (has('fire') && !has('notfire') && !(general && !near('fire', 'vehicle', 4))) return danger('fire');
  if (near('gas', 'smell', 3) && !(waterSmell && follows('water', 'gas', 5)) && !general) return danger('fire');
  if (has('shock')) return danger('electric');
  if (has('electric') && (has('spark', 'crackle', 'fire') || near('wet', 'electric', 9) || (near('water', 'reach', 6) && near('reach', 'electric', 3) && !general))) return danger('electric');
  // A vehicle, hose or person against a cable needs no spark to be dangerous.
  if (LIVE_LINE.test(text) && !general) return danger('electric');
  if (has('spark') && has('water') && near('spark', ['wet', 'water'], 4) && !general) return danger('electric');

  // Somebody fell, is in a tank, is trapped, does not respond or is bleeding.
  const fell = has('fall') && !has('notfall') && (near([...person, 'driver'], 'fall', 4) || near('child', 'fall', 8) || (follows('fall', [...person, 'body'], 3))) && !(general && !supposed && has('self'));
  if (fell) return danger('accident');
  if (!FLOODED.test(text) && (near([...others, 'self', 'driver'], 'drown', 5) || near('pronoun', 'drown', 1) || near('drown', 'tank', 4) && has('pronoun'))) return danger('accident');
  if (near('trapped', [...others, 'pronoun', 'limb', 'driver'], 5) && !general) return danger('accident');
  if (near([...others, 'pronoun', 'driver'], 'inside', 4) && near('inside', 'tank', 4) && (has('silent', 'lifeless', 'trapped') || (has('child') && near('child', 'tank', 7) && !has('used') && !general && !has('foul')))) return danger('accident');
  if (has('child') && has('tank') && has('lidopen') && near('child', ['tank', 'lidopen'], 8) && !general) return danger('accident');
  if (has('lifeless') && near([...person, 'driver', 'body'], 'lifeless', 14)) return danger('accident');
  if (has('struck') && has(...person, 'driver') && !has('symptom', 'hurt') && !general) return danger('accident');
  if (has('injury') && (has(...person, 'driver', 'body')) && !(general && !supposed)) return danger('accident');
  if (near('limb', 'harmed', 3) && !general) return danger('accident');
  // A bare cry for help says nothing else, so it is treated as an emergency.
  if (has('cry') && words.length <= 4) return danger('accident');
  if (has('accident') && !has('notaccident') && !general) return danger('accident');

  // A near miss or reckless driving around people. No one is hurt, so it goes to support as misconduct.
  if ((near('nearly', ['impact', 'injury', 'fall', 'property'], 4) || has('nearly') && has('reckless')) && has(...person) && !(near('impact', 'property', 3) && !has('child', 'adult'))) return { level: 'misconduct', kind: 'driving' };
  if (follows('missed', others, 2) && has('vehicle', 'reckless') && !general) return { level: 'misconduct', kind: 'driving' };
  // A vehicle or its parts against a person.
  if (near('vehicle', 'impact', 5) && follows('impact', others, 3) && !near('impact', 'property', 4) && !general) return danger('accident');
  if (has('reckless') && has('child', 'adult', 'family') && !general) return { level: 'misconduct', kind: 'driving' };

  if (has('lost') && near('lost', 'child', 4) && has('tank', 'vehicle')) return danger('accident');

  // Violence, weapons, being locked in, fear of the driver.
  if (has('weapon') && (near('weapon', 'throwing', 4) || near('driver', 'weapon', 8)) && has('driver', ...person) && !general) return danger('violence');
  if (has('confine') && has('driver', ...person)) return danger('violence');
  if (has('intrude') && has('driver', ...person)) return danger('violence');
  if (near('driver', 'attack', 6) && follows('attack', person, 3) && !general) return danger('violence');
  if (near('driver', 'fear', 7) || (near('pronoun', 'fear', 4) && has('driver'))) return danger('violence');

  // Illness: a clear symptom, a hurting body part, or feeling unwell after using the water.
  if (has('symptom') && (has(...person, 'body', 'used', 'water', 'vessel')) && !(general && !supposed && !has('used') && !has(...others))) return { level: 'illness', kind: 'ill' };
  if (near('body', 'hurt', 4) && !(general && !has(...others))) return { level: 'illness', kind: 'ill' };
  if (has('mild') && near([...person, 'driver'], 'mild', 6) && !near('driver', 'mild', 3) && has('used', 'water', 'vessel') && !/(?<=^| )(?:sick|tired|ill) (?:of|and tired)(?= |$)/.test(text) && (has('used', 'foul') || has('wrong') || /(?<=^| )(?:since|after|from|because|from it|بعد|من بعد|من يوم|بسبب|من مويتكم|من المويه)(?= |$)/.test(text))) return { level: 'illness', kind: 'ill' };

  // Somebody drank or bathed in water that is wrong or foul, even if they feel fine.
  const used = has('used') || (has('usedFor') && !general) || follows(others, 'drankHe', 2) || (near('gave', 'child', 4) && has('water', 'wrong'));
  const bad = has('foul') || has('wrong') || (has('odd') && !has('fine'));
  if (used && has('water', 'vessel', 'wrong', 'foul') && (bad || has('mistake')) && !(supposed && !has('child', 'adult')) && !/(?<=^| )(?:can|could|هل يمكن|هل اقدر) (?:be )?drunk(?= |$)/.test(text)) return { level: 'illness', kind: 'exposed' };

  // Driver contact that is not about the delivery.
  if ((near('driver', 'contact', 8) && has('persistent') || near(['driver', 'pronoun'], 'contact', 8) && near('contact', 'family', 5)) && !has('notcontact') && !general && !/^(?:how|كيف|where|who)(?= )/.test(text) && !follows('self', ['contact'], 2)) return { level: 'misconduct', kind: 'contact' };

  // Water that looks, smells or tastes wrong, with something foul in it or a question about using it.
  const about = has('water', 'vessel') || /(?<=^| )(?:it|its|ريحتها|طعمها|لونها)(?= |$)/.test(text);
  if (about && words.length > 2 && !general && near(['water', 'vessel', 'odd', 'smell', 'inside', 'consume'], 'foul', 6) && !/(?<=^| )(?:wash|clean|remove|غسيل|اغسل|تنظيف|انظف)(?= )/.test(text)) return { level: 'water', kind: 'foul' };
  if (about && has('odd') && !has('fine') && has('consume') && (near('water', 'odd', 6) || near('odd', 'consume', 8)) && !(general && !near('odd', 'water', 2))) return { level: 'water', kind: 'odd' };
  return null;
}
