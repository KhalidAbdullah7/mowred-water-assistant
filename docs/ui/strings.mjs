// Interface text in both languages. Policy text and answers come from docs/data.

// Arabic counts change the noun: 3 to 10 take the plural, 11 to 99 the singular with tanween, and full hundreds the plain singular.
export function arabicCount(n, { one, two, few, many, hundred }) {
  if (n === 1) return one;
  if (n === 2) return two;
  const rest = n % 100;
  return `${n} ${rest >= 3 && rest <= 10 ? few : rest >= 11 ? many : hundred}`;
}
const questionsAr = (n) => arabicCount(n, { one: 'سؤال واحد', two: 'سؤالين', few: 'أسئلة', many: 'سؤالًا', hundred: 'سؤال' });
function wordingCheckAr(matched, total) {
  if (matched === total) {
    if (total === 1) return 'طابق السطر البند (1 من 1)';
    if (total === 2) return 'طابق السطران البندين (2 من 2)';
    return `طابقت كل الأسطر البنود (${matched} من ${total})`;
  }
  if (matched === 0) {
    const clauses = total === 1 ? 'البند' : total === 2 ? 'البندين' : 'البنود';
    return `لم يطابق أي سطر، والمعروض نص ${clauses}`;
  }
  return `طابق البنود ${matched} من ${total}، والباقي نص البند`;
}
function wordingCheckEn(matched, total) {
  if (matched === total) {
    if (total === 1) return 'The line matched the clause (1 of 1)';
    if (total === 2) return 'Both lines matched the clauses (2 of 2)';
    return `All lines matched the clauses (${matched} of ${total})`;
  }
  if (matched === 0) {
    return total === 1 ? 'No line matched the clause; clause text is shown' : 'No lines matched the clauses; clause text is shown';
  }
  const rest = total - matched === 1 ? 'the rest is clause text' : 'the rest are clause text';
  return `${matched} of ${total} lines matched the clauses; ${rest}`;
}
// Keeps a Latin code in one piece inside Arabic text.
const code = (c) => `\u2066${c}\u2069`;

export const STRINGS = {
  ar: {
    dir: 'rtl', other: 'English', otherCode: 'en', brand: 'مورِد',
    skip: 'انتقل إلى المحتوى', nav: 'الصفحات', ask: 'اسأل', score: 'النتائج', policies: 'السياسات',
    themeDark: 'الوضع الداكن', themeLight: 'الوضع الفاتح',
    titles: { ask: 'مورِد | دليل طلب صهاريج المياه', score: 'النتائج | مورِد', policies: 'السياسات | مورِد' },
    eyebrow: 'دليل مورِد', h1: 'كيف تطلب صهريج مياه وتتابع توصيله؟',
    lead: 'اسأل عن الطلب والأسعار والتوصيل والاسترداد والشكاوى وجودة المياه. كل إجابة مأخوذة من سياسات مورِد مع رقم البند.',
    method: 'يبحث مورِد في السياسات ويعرض نصوصها. يمكنك تشغيل نموذج محلي لإعادة صياغتها. لا ينفذ مورِد طلبات حقيقية.',
    modelWording: 'صياغة المودل', modelEnable: 'تشغيل', modelDisable: 'تعطيل', modelRetry: 'إعادة المحاولة',
    modelDownload: 'التنزيل الأول 1.1 غيغابايت من مستودع عام، ويحتفظ المتصفح بالملفات ما دامت المساحة متاحة. سؤالك يبقى على جهازك.',
    modelPhaseProbe: 'جارٍ فحص الجهاز', modelPhaseDownload: 'جارٍ التنزيل', modelPhaseInitialize: 'جارٍ تجهيز النموذج',
    modelCancelDownload: 'إلغاء التنزيل', modelCancelNote: 'إلغاء التنزيل يعني أن التنزيل التالي يبدأ من الصفر.', modelReady: 'جاهز على جهازك',
    modelUnsupported: 'لا يدعم هذا الجهاز الصياغة المحلية، وستظهر الإجابة الموثّقة كالمعتاد.',
    modelFailed: 'تعذّر تشغيل النموذج، وستظهر الإجابة الموثّقة كالمعتاد.',
    pipelineQuestion: 'السؤال', pipelineWording: 'الصياغة', pipelineCheck: 'فحص الصياغة', tps: 'رمز/ث',
    modelLineLabel: 'صياغة المودل', policyLineLabel: 'نص البند', clauseColumnLabel: 'البند الذي قرأه',
    wordingCheck: wordingCheckAr,
    checking: 'قيد الفحص', figuresMatched: 'تطابقت الأرقام', noFigures: 'لا أرقام', incomplete: 'لم يكتمل',
    wordingWriting: 'جارٍ تعديل الصياغة', stop: 'إيقاف', wordingStopped: 'توقفت الصياغة.',
    wordingHidden: 'أُخفيت الصياغة لأنها لم تجتز الفحص.', verifiedText: 'النص الموثّق',
    wordingLimit: 'المودل يعدّل الصياغة تعديلًا خفيفًا، والسطر الذي يخرج عن كلمات البند يُستبدل بنص البند.',
    checkPassRate: 'أسطر المودل التي اجتازت الفحص من مجموع الأسطر المرسلة إليه', differFromClause: 'منها ما يختلف عن نص البند',
    firstTokenTime: 'زمن أول رمز', generationSpeed: 'سرعة التوليد', fullAnswerTime: 'زمن الإجابة كاملة',
    wordingPrivacy: 'لا نحفظ الأسئلة ولا نرسلها.', wordingModelTiming: 'الأزمنة أعلاه لتوليد النموذج فقط.',
    wordingScope: 'نسبة اجتياز الفحوص هي أسطر المودل التي اجتازت الفحص من مجموع الأسطر المرسلة إليه، على أسئلة التطوير التي رآها الفريق. فحوص شكلية فقط، ولا تقيس صحة المعنى ولا تُجمع مع دقة الإجابات الموثّقة.',
    wordingLoadFailed: 'تعذّر تحميل أرقام صياغة المودل.', wordingLoading: 'جارٍ تحميل أرقام الصياغة',
    label: 'سؤالك', placeholder: 'مثلًا: تأخر الوايت، وش أسوي؟', submit: 'اعرض الإجابة', hint: 'لا تكتب بيانات شخصية.',
    tryOrder: 'جرّب طلبًا تجريبيًا', orderQuery: (id) => `ما حالة الطلب ${id}؟`,
    top: 'أسئلة شائعة',
    questions: ['كيف أطلب وايت مياه؟', 'هل الخدمة متاحة في مدينتي؟', 'وش أنواع المياه المتاحة؟', 'كيف أختار حجم الصهريج؟', 'وين أتابع طلبي؟', 'تأخر الصهريج، وش أسوي؟', 'كيف ألغي الطلب؟', 'دفعت وما تأكد الاستلام، هل أسترد المبلغ؟', 'كيف أبلغ عن مشكلة في جودة المياه؟', 'كيف أسجّل كمزوّد خدمة؟'],
    empty: 'اختر سؤالًا أو اكتب سؤالك.',
    loading: 'جارٍ تجهيز السياسات', failed: 'تعذّر تحميل السياسات.', retry: 'إعادة المحاولة',
    kinds: { answer: 'من السياسات', tool: 'طلب تجريبي', clarify: 'سؤال للتوضيح', refuse: 'حدود المساعد', escalate: 'يحتاج إلى الدعم', welcome: 'ترحيب' },
    youAsked: 'سألت', steps: 'الخطوات', conditions: 'الشروط والحدود', next: 'الخطوة التالية', related: 'ما تذكره السياسات',
    toolNote: 'هذه بيانات تجريبية ثابتة، وليست طلبًا حقيقيًا.',
    sources: 'المراجع', clause: (n) => `البند ${n}`, orderSource: (id) => `بيانات الطلب التجريبي ${id}`, orderSourceBody: 'سجل ثابت ضمن بيانات المشروع. الأسعار والتعويض محسوبة من جدول القواعد.',
    showClause: 'نص البند', openPolicy: 'افتح البند في السياسات', cite: (n) => `المرجع ${n}`,
    checks: 'فحوص المراجع', checksPassed: (n, lines) => `اجتازت كل الأسطر الواردة من السياسات (${lines}) الفحوص الخمسة.`,
    checkNames: { cited: 'لكل سطر مرجع', exists: 'المرجع موجود في السياسات', given: 'المرجع من البنود المسترجعة لهذا السؤال', inForce: 'النسخة سارية وليست منتهية', supports: 'النص والأرقام مطابقة للبند' },
    checksLimit: 'هذه فحوص شكلية تؤكد مصدر السطر، ولا تقيس مدى ملاءمة الإجابة لسؤالك.',
    helpful: 'هل أفادتك الإجابة؟', yes: 'نعم', no: 'لا', thanks: 'سُجل تقييمك في هذه الجلسة.', newQuestion: 'سؤال جديد',
    answered: 'ظهرت الإجابة', accuracyLink: (p, n) => `دقة الإجابات في الاختبار ${p} من ${questionsAr(n)}`, accuracyPending: 'لم تُقس دقة الإجابات بعد',
    footer: 'مورِد مشروع تعليمي، وسياساته وطلباته تجريبية وليست خدمة فعلية.',
    modelCredit: 'الصياغة المحلية بنموذج LFM3-1.7B من Liquid AI برخصة', modelLicense: 'LFM Open License v1.0',
    policiesTitle: 'سياسات مورِد التجريبية', policiesLead: 'هذه كل النصوص التي يجيب منها المساعد. كتبناها لهذا المشروع، ولكل بند رابط مباشر.',
    policyVersion: (v, d) => `الإصدار ${v}، سارٍ من ${d}`, policyList: 'قائمة السياسات', back: 'العودة إلى الإجابة',
    rules: 'جدول القواعد', rulesLead: 'كل رقم في السياسات يأتي من هذا الجدول، ولهذا لا يختلف بين سياسة وأخرى.', ruleName: 'القاعدة', ruleValue: 'القيمة', showRules: 'اعرض القواعد', clauseCount: (n) => `${n} بنود`, linkTo: 'رابط',
    scoreTitle: 'نتائج الاختبار', others: 'مقاييس أخرى', notMeasured: 'لم تُقس بعد',
    notMeasuredBody: 'تُقاس الدقة بأسئلة يكتبها مُختبِر مستقل لم يشارك في بناء المساعد. ستظهر النتائج هنا بعد تشغيل الاختبار، كما هي دون انتقاء.',
    scoreLoadFailed: 'تعذّر تحميل نتائج الاختبار. صفحة الأسئلة تعمل كالمعتاد.',
    plan: 'ما سنقيسه', target: 'الهدف', result: 'النتيجة', metric: 'المقياس', noData: 'لا توجد بيانات بعد', dash: '—',
    accuracy: 'دقة الإجابات', accuracyBody: (n) => `من ${questionsAr(n)}، وإجاباتها كلها في السياسات أو في الطلبات التجريبية. السؤال صحيح فقط إذا ظهر الموضوع المطلوب والحقائق المطلوبة ومراجع سليمة، دون معلومة ممنوعة.`,
    scripted: 'التصحيح آلي وفق معيار مكتوب مسبقًا، ولا يقيس رضا المستخدمين.',
    metrics: { answerAccuracy: 'دقة الإجابات', refusalAccuracy: 'دقة الامتناع', citationValidity: 'سلامة المراجع', allCases: 'كل الحالات', falseRefusals: 'امتناع خاطئ', hybridHit5: 'البند الصحيح ضمن أول 5 نتائج', browserP95Ms: 'زمن الإجابة في المتصفح (p95)' },
    metricNotes: { refusalAccuracy: 'أسئلة خارج السياسات امتنع عنها بالسبب الصحيح', citationValidity: 'إجابات اجتازت كل أسطرها الفحوص الخمسة', allCases: 'إجابة أو أداة أو توضيح أو امتناع أو إحالة، كما هو متوقع', falseRefusals: 'أسئلة لها إجابة وامتنع عنها، والأقل أفضل' },
    round: (n, p, a, b) => `الجولة ${n === 1 ? 'الأولى' : n === 2 ? 'الثانية' : n}: ${p} (${a} من ${b}).`, roundNote: 'أسئلة كل جولة مختلفة، فلا تُقارن النتيجتان مباشرة.', language: 'اللغة', topic: 'الموضوع',
    byLanguage: 'حسب اللغة', byDomain: 'حسب الموضوع', languages: { ar: 'العربية', en: 'الإنجليزية' }, answers: 'الإجابات', all: 'كل الحالات',
    domains: { ordering: 'الطلب', tracking: 'التتبع والاستلام', water_types: 'أنواع المياه', tanker_size: 'سعة الصهريج', coverage: 'التغطية', delivery_time: 'وقت التوصيل', cancellation: 'الإلغاء', refund: 'الاسترداد والتعويض', payment: 'الدفع والأسعار', complaints: 'الشكاوى', water_quality: 'جودة المياه', driver_conduct: 'السائق', account: 'الحساب', privacy: 'الخصوصية', providers: 'المزوّدون', accreditation: 'الاعتماد', out_of_scope: 'خارج النطاق' },
    retrieval: 'مقارنة طرق البحث', retrievalBody: 'هل ظهر البند الصحيح بين النتائج الأولى قبل اختيار الموضوع؟', methods: { bm25: 'BM25 للكلمات', vectors: 'مقاطع الحروف', hybrid: 'الدمج بينهما' }, method_: 'الطريقة',
    how: 'كيف قيست', howItems: ['كتب الأسئلة مُختبِر مستقل بعد اكتمال المساعد، ولم يرها من بناه قبل القياس.', 'نصف الأسئلة عربي ونصفها إنجليزي، ونصف العربي بلهجة سعودية.', 'الأرقام المعلنة من أول تشغيل. يحفظ ملف النتائج كل سؤال وما ظهر له وسبب الخطأ إن وُجد.'],
    corrected: (x, y) => `عُدّل السبب المتوقع لسؤال واحد بعد القياس لأنه خالف نص السياسة. كانت نتيجة كل الحالات ${x.numerator} من ${x.denominator} قبل ذلك، ثم ${y.numerator} من ${y.denominator} بعده. تعرض الصفحة النتيجة الأولى، ولم تتغير دقة الإجابات.`,
    frozen: (c) => `قيست هذه النتيجة على النسخة ${code(c)}. أُصلحت بعدها رسائل السلامة وبعض الصياغات، ولم يُرفع الرقم.`,
    seen: 'أسئلة سبق أن رآها الفريق', seenBody: 'أعدنا أسئلة الجولتين على النسخة الحالية للتأكد من الإصلاحات. رأى الفريق هذه الأسئلة، فلا تدل نتائجها على الدقة مع أسئلة جديدة.',
    session: 'هذه الجلسة فقط', sessionBody: 'أرقام من هذا التبويب وحده. لا نحفظ الأسئلة ولا نرسل شيئًا.', sessionTiming: 'الأزمنة هنا للإجابة الموثّقة فقط، لا لصياغة المودل.', reset: 'مسح أرقام الجلسة',
    sessionRows: { contained: 'أُجيب عنها دون إحالة', escalated: 'أُحيلت إلى الدعم', refused: 'امتنع عنها المساعد', helpful: 'إجابات مفيدة', p50: 'زمن الإجابة، الوسيط', p95: 'زمن الإجابة، p95' },
    of: (a, b) => `${a} من ${b}`, ms: (n) => `${n} مللي ثانية`,
  },
  en: {
    dir: 'ltr', other: 'العربية', otherCode: 'ar', brand: 'Mowred',
    skip: 'Skip to content', nav: 'Pages', ask: 'Ask', score: 'Scorecard', policies: 'Policies',
    themeDark: 'Dark theme', themeLight: 'Light theme',
    titles: { ask: 'Mowred | Water tanker ordering guide', score: 'Scorecard | Mowred', policies: 'Policies | Mowred' },
    eyebrow: 'Mowred guide', h1: 'How do you order and track a water tanker?',
    lead: 'Ask about orders, prices, delivery, refunds, complaints and water quality. Every answer comes from Mowred’s policies, with the clause number.',
    method: 'Mowred finds and displays policy text. An optional local model can reword it. Mowred cannot act on real orders.',
    modelWording: 'Model wording', modelEnable: 'Enable', modelDisable: 'Disable', modelRetry: 'Retry',
    modelDownload: 'First download is 1.1 GB from a public hub. Your browser caches files as space permits. Your question stays on this device.',
    modelPhaseProbe: 'Checking device', modelPhaseDownload: 'Downloading', modelPhaseInitialize: 'Preparing model',
    modelCancelDownload: 'Cancel download', modelCancelNote: 'Cancelling means the next download starts again from zero.', modelReady: 'Ready on this device',
    modelUnsupported: 'This device cannot run local wording. The verified answer is still available.',
    modelFailed: 'The model could not run. The verified answer is still available.',
    pipelineQuestion: 'Question', pipelineWording: 'Wording', pipelineCheck: 'Wording check', tps: 'tokens/s',
    modelLineLabel: 'Model wording', policyLineLabel: 'Clause text', clauseColumnLabel: 'Clause it read',
    wordingCheck: wordingCheckEn,
    checking: 'Checking', figuresMatched: 'Figures matched', noFigures: 'No figures', incomplete: 'Incomplete',
    wordingWriting: 'Editing wording', stop: 'Stop', wordingStopped: 'Wording stopped.',
    wordingHidden: 'Model wording was hidden because it failed a check.', verifiedText: 'Verified text',
    wordingLimit: 'The model only edits lightly. A line that departs from the clause\'s words is replaced by the clause.',
    checkPassRate: 'Model lines that passed the check out of lines sent to it', differFromClause: 'Of those, differ from the clause',
    firstTokenTime: 'First-token time', generationSpeed: 'Generation speed', fullAnswerTime: 'Full answer time',
    wordingPrivacy: 'Questions are never stored or sent.', wordingModelTiming: 'The times above cover model generation only.',
    wordingScope: 'Check pass rate is model lines that passed the check out of lines sent to it, on seen development questions. Structural checks only; they do not measure meaning and are not combined with verified answer accuracy.',
    wordingLoadFailed: 'Model wording figures could not load.', wordingLoading: 'Loading model wording figures',
    label: 'Your question', placeholder: 'For example: My tanker is late. What can I do?', submit: 'Show answer', hint: 'Leave out personal details.',
    tryOrder: 'Try a sample order', orderQuery: (id) => `What is the status of order ${id}?`,
    top: 'Top questions',
    questions: ['How do I order a water tanker?', 'Which cities are covered?', 'Which water types can I order?', 'How do I choose a tanker size?', 'Where can I track my order?', 'What should I do if delivery is late?', 'How do I cancel an order?', 'Can I get a refund if I paid but receipt was never confirmed?', 'How do I report a water quality issue?', 'How do I register as a provider?'],
    empty: 'Pick a question or type your own.',
    loading: 'Loading policies', failed: 'The policies could not load.', retry: 'Retry',
    kinds: { answer: 'From the policies', tool: 'Sample order', clarify: 'Quick question', refuse: 'Assistant limits', escalate: 'Needs support', welcome: 'Welcome' },
    youAsked: 'You asked', steps: 'Steps', conditions: 'Conditions and limits', next: 'Next step', related: 'What the policies do say',
    toolNote: 'This is fixed sample data, not a real order.',
    sources: 'Sources', clause: (n) => `Clause ${n}`, orderSource: (id) => `Sample order ${id} data`, orderSourceBody: 'A fixed record in the project data. Prices and compensation are calculated from the rulebook.',
    showClause: 'Clause text', openPolicy: 'Open this clause in Policies', cite: (n) => `Source ${n}`,
    checks: 'Citation checks', checksPassed: (n, lines) => `Every line taken from the policies (${lines}) passed all five checks.`,
    checkNames: { cited: 'Each line has a source', exists: 'The source exists in the policies', given: 'The source was retrieved for this question', inForce: 'The clause is current, not expired', supports: 'The text and figures match the clause' },
    checksLimit: 'These are structural checks. They confirm where a line came from, not how well it fits your question.',
    helpful: 'Was this helpful?', yes: 'Yes', no: 'No', thanks: 'Your vote is saved for this session.', newQuestion: 'New question',
    answered: 'Answer shown', accuracyLink: (p, n) => `Answer accuracy in testing: ${p} of ${n} questions`, accuracyPending: 'Answer accuracy is not yet measured',
    footer: 'Mowred is an educational project. Its policies and orders are demo data, not a live service.',
    modelCredit: 'Local wording uses the LFM3-1.7B model by Liquid AI under the', modelLicense: 'LFM Open License v1.0',
    policiesTitle: 'Mowred demo policies', policiesLead: 'This is all the text the assistant answers from. We wrote it for this project, and every clause has its own link.',
    policyVersion: (v, d) => `Version ${v}, in force from ${d}`, policyList: 'Policy list', back: 'Back to the answer',
    rules: 'Rulebook', rulesLead: 'Every figure in the policies comes from this table, so it cannot differ between two policies.', ruleName: 'Rule', ruleValue: 'Value', showRules: 'Show the rules', clauseCount: (n) => `${n} clauses`, linkTo: 'Link to',
    scoreTitle: 'Test results', others: 'Other measures', notMeasured: 'Not yet measured',
    notMeasuredBody: 'Accuracy is measured with questions from an independent tester who did not build the assistant. Results will appear here after the test runs, exactly as they come out.',
    scoreLoadFailed: 'The test results could not load. The Ask page still works.',
    plan: 'What will be measured', target: 'Target', result: 'Result', metric: 'Metric', noData: 'No data yet', dash: '—',
    accuracy: 'Answer accuracy', accuracyBody: (n) => `Out of ${n} questions that the policies or sample orders can answer. A question counts only if the right topic, the required facts and valid sources all appear, with no forbidden claim.`,
    scripted: 'Scored by a script against criteria written in advance. It does not measure user satisfaction.',
    metrics: { answerAccuracy: 'Answer accuracy', refusalAccuracy: 'Refusal accuracy', citationValidity: 'Citation validity', allCases: 'All cases', falseRefusals: 'False refusals', hybridHit5: 'Right clause in the top 5 results', browserP95Ms: 'Answer time in the browser (p95)' },
    metricNotes: { refusalAccuracy: 'Questions outside the policies, declined for the right reason', citationValidity: 'Responses where every line passed all five checks', allCases: 'Answer, tool, clarification, refusal or referral, as expected', falseRefusals: 'Answerable questions that were declined. Lower is better' },
    round: (n, p, a, b) => `Round ${n}: ${p} (${a} of ${b}).`, roundNote: 'Each round used different questions, so the two results are not directly comparable.', language: 'Language', topic: 'Topic',
    byLanguage: 'By language', byDomain: 'By topic', languages: { ar: 'Arabic', en: 'English' }, answers: 'Answers', all: 'All cases',
    domains: { ordering: 'Ordering', tracking: 'Tracking and receipt', water_types: 'Water types', tanker_size: 'Tanker size', coverage: 'Coverage', delivery_time: 'Delivery time', cancellation: 'Cancellation', refund: 'Refunds and compensation', payment: 'Payment and prices', complaints: 'Complaints', water_quality: 'Water quality', driver_conduct: 'Drivers', account: 'Account', privacy: 'Privacy', providers: 'Providers', accreditation: 'Accreditation', out_of_scope: 'Out of scope' },
    retrieval: 'Search methods compared', retrievalBody: 'Did the right clause appear among the first results, before a topic was chosen?', methods: { bm25: 'BM25 on words', vectors: 'Character pieces', hybrid: 'Both combined' }, method_: 'Method',
    how: 'How it was measured', howItems: ['An independent tester wrote the questions after the assistant was finished. Its builder did not see them before scoring.', 'Half the questions are Arabic and half English. Half the Arabic ones are in Saudi dialect.', 'The published figures come from the first run. The results file keeps each question, what was shown and why it failed if it did.'],
    corrected: (x, y) => `The expected reason of one question was corrected after scoring, because it contradicted the policy text. All cases scored ${x.numerator} of ${x.denominator} before the correction and ${y.numerator} of ${y.denominator} after it. This page shows the first figure. Answer accuracy did not change.`,
    frozen: (c) => `Measured on version ${c}. Safety replies and some wording were fixed after this measurement, and the figure was not raised.`,
    seen: 'Questions already seen', seenBody: 'Both rounds were run again on the current version to check the fixes. The team has seen these questions, so the results say nothing about accuracy on new ones.',
    session: 'This session only', sessionBody: 'Figures from this tab alone. Questions are not stored and nothing is sent.', sessionTiming: 'The times here cover the verified answer only, not model wording.', reset: 'Clear session figures',
    sessionRows: { contained: 'Answered without referral', escalated: 'Referred to support', refused: 'Declined', helpful: 'Rated helpful', p50: 'Answer time, median', p95: 'Answer time, p95' },
    of: (a, b) => `${a} of ${b}`, ms: (n) => `${n} ms`,
  },
};
