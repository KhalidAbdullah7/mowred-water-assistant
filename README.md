<div align="center">

# مورِد | Mowred

**مساعد ذكي بالعربية والإنجليزية لأسئلة صهاريج المياه، وكل إجابة معها رقم البند ( مشروع تابع لبرنامج بناء أنظمة وكلاء ذكاء اصطناعي - @SDAIAAcademy أكاديمية سدايا )**

**A bilingual water tanker assistant that shows the policy clause behind every answer**

### [جرّب مورِد الآن · Open the live demo](https://khalidabdullah7.github.io/mowred-water-assistant/)

مشروع تدريبي ضمن برنامج «بناء أنظمة وكلاء الذكاء الاصطناعي» في [أكاديمية سدايا · SDAIA Academy](https://github.com/SDAIAAcademy)

[العربية](#العربية) · [English](#english) · [النتائج · Results](#النتائج--results) · [التفاصيل التقنية · Method](METHOD.md)

![صفحة الأسئلة في مورِد: صندوق السؤال على شكل صهريج، وتحته إجابة مع أرقام البنود](assets/ask-ar.png)

</div>

## العربية

<div dir="rtl">

تكتب سؤالك بالفصحى أو باللهجة السعودية، مثل «تأخر الوايت، وش أسوي؟». يبحث مورِد في 110 بنود من سياساته، ويعرض الإجابة والخطوات والشروط مع رقم البند. وإذا شغّلت النموذج المحلي، يعدّل صياغة الإجابة أمامك كلمة كلمة داخل متصفحك.

> مورِد مشروع تعليمي أعددته خلال برنامج «بناء أنظمة وكلاء الذكاء الاصطناعي» في [أكاديمية سدايا (@SDAIAAcademy)](https://github.com/SDAIAAcademy). سياساته وأسعاره وطلباته تجريبية، وليس خدمة فعلية ولا منتجًا رسميًا للأكاديمية.

### جرّب هذه الأسئلة

| السؤال | ما الذي يوضحه |
|---|---|
| متى ترجع فلوسي لو وافقتوا على الاسترجاع؟ | الإجابة من البنود، والنموذج يكتب مباشرة |
| لو كنسلت بعد ما طلع السواق كم يخصمون علي؟ | الرسوم وشروطها برقم البند |
| هل أستحق تعويضًا عن الطلب A39؟ | حساب التعويض من بيانات طلب تجريبي |
| الموية ريحتها غريبة | تنبيه السلامة قبل أي إجابة |

### كيف يعمل

```mermaid
flowchart TB
  A["السؤال"] --> B["فحص السلامة"] --> C["البحث في البنود وفحص المراجع"] --> D["الإجابة الموثّقة"]
  D -. "اختياري" .-> E["المودل يعدّل الصياغة، والكود يفحص كل سطر"]
```

1. **السلامة أولًا:** رسائل الخطر تحصل على تنبيه مناسب، ولا تصل إلى النموذج.
2. **البحث:** يجمع بين البحث بالكلمات (BM25) وتشابه مقاطع الحروف، فيفهم اختلاف الكتابة واللهجة.
3. **التحقق:** لا يظهر سطر إلا إذا كان له بند موجود وساري المفعول ومطابق للنص والأرقام.
4. **الصياغة الاختيارية:** يقرأ النموذج بندًا واحدًا في كل مرة. وإذا خرج عن كلمات البند أو أرقامه أو شروطه، يظهر نص البند بدلًا منه.

### تشغيل النموذج المحلي

افتح الموقع في Chrome أو Edge على كمبيوتر يدعم WebGPU، واضغط **تشغيل** في «صياغة المودل». ينزّل المتصفح نحو 1.1 غيغابايت في المرة الأولى، ثم يستخدم النسخة المحفوظة ما دامت المساحة متاحة. تأتي الملفات من Hugging Face وjsDelivr عند التشغيل فقط. لا يُرسل سؤالك ولا يُحفظ، ولا يدخل في مدخلات النموذج. يظهر الكلام بسرعة تناسب القراءة، أما الأرقام المعروضة فهي سرعة التوليد الفعلية.

![النموذج يكتب السطر الثاني، وبجانبه البند الذي قرأه](assets/model-ar.png)

### حدوده

- يعرف ما في سياساته فقط، وقد يخطئ في فهم صياغة غير مألوفة أو يعرض بندًا قريبًا.
- النموذج يعدّل تعديلًا خفيفًا، وكثيرًا ما يعيد نص البند كما هو. فحص الكلمات لا يضمن صحة المعنى دائمًا، ولهذا تبقى الإجابة الموثّقة ظاهرة تحته.
- فحص السلامة يعتمد على كلمات مكتوبة مسبقًا، وقد تفوته بعض الرسائل. مورِد لا يرسل بلاغات ولا ينفذ طلبات.

</div>

## English

Ask in Arabic, Saudi dialect or English, for example "My tanker is late. What can I do?". Mowred searches 110 clauses in its own policies and shows the answer, steps and conditions with the clause number. If you turn on the local model, it lightly edits the wording as you watch, inside your browser.

> Mowred is an educational project I made during the "Building AI Agent Systems" programme at [SDAIA Academy (@SDAIAAcademy)](https://github.com/SDAIAAcademy). Its policies, prices and orders are demo data. It is not a live service or an official Academy product.

### How it works

1. **Safety first.** Messages about danger get a suitable notice and never reach the model.
2. **Search.** It combines word search (BM25) with character similarity, so it copes with spelling and dialect.
3. **Verification.** A line appears only if its clause exists, is in force and matches the text and figures.
4. **Optional wording.** The model reads one clause line at a time. If it departs from the clause's words, figures or conditions, the clause is shown instead.

### Use the local model

Open the demo in desktop Chrome or Edge with WebGPU and press **Enable** under "Model wording". The first download is about 1.1 GB; later visits use the browser's copy while space allows. Files come from Hugging Face and jsDelivr, only after you press Enable. Your question is not sent, stored or given to the model. Words appear at reading pace, while the figures shown are the real generation speed.

### Limits

- It knows only its own policies. Unusual wording may be misread or matched to a nearby clause.
- The model edits lightly and often repeats the clause. The word check cannot always guarantee meaning, so the verified answer stays on the page below it.
- The safety check uses words written in advance and can miss a message. Mowred sends no reports and carries out no orders.

### Run it on your computer

You need Node 22 or later. The build and tests also need Python 3.11 or later.

```sh
git clone https://github.com/KhalidAbdullah7/mowred-water-assistant.git
cd mowred-water-assistant
npm start
```

Open the address it prints. Test commands, file layout and evaluation method are in [METHOD.md](METHOD.md).

## النتائج · Results

<div dir="rtl">

كتب الأسئلة مختبِر مستقل، ولم يرها النظام قبل القياس. الهدف 85%، والنتيجة أقل منه بقليل، وننشرها كما هي.

</div>

An independent tester wrote these questions, and the system had not seen them before scoring. The target was 85%. The result falls just short and is published as measured.

<!-- results:start -->
|المقياس|Metric|Result|Target|
|---|---|---:|---:|
|دقة الإجابات|Answer accuracy|83.3% (90/108)|85%|
|دقة الإجابات بالعربية|Arabic answer accuracy|85.2% (46/54)|—|
|دقة الإجابات بالإنجليزية|English answer accuracy|81.5% (44/54)|—|
|دقة الامتناع|Refusal accuracy|79.2% (19/24)|90%|
|امتناع خاطئ|False refusals|2.8% (3/108)|—|
|كل الحالات|All cases|83.1% (133/160)|—|
|سلامة المراجع|Citation validity|100.0% (138/138)|100%|
|البند الصحيح ضمن أول 5 نتائج|Right clause in the top 5|88.5% (85/96)|95%|

هذه نتائج أول تشغيل، وقيست على نسخة تطوير سابقة (`63a29c8`) قبل هذا الريبو. أُصلحت بعدها رسائل السلامة وبعض الصياغات، ولم يُرفع الرقم.

These are the results of the first run, measured on an earlier development version (`63a29c8`) from before this repository. Safety replies and some wording were fixed after this measurement, and the figure was not raised.

عُدّل السبب المتوقع لسؤال واحد بعد القياس. كل الحالات قبل التعديل 83.1% (133/160)، وبعده 83.8% (134/160). يعرض الجدول النتيجة الأولى.

The expected reason of one question was corrected after scoring. All cases were 83.1% (133/160) before the correction and 83.8% (134/160) after it. The table shows the first figure.

الجولة الأولى: 72.2% (78/108). أسئلة كل جولة مختلفة، فلا تُقارن النتيجتان مباشرة.

Round 1: 72.2% (78/108). Each round used different questions, so the two results are not directly comparable.
<!-- results:end -->

<!-- wording:start -->
### صياغة المودل · Model wording

أرقام من أسئلة التطوير التي رآها الفريق، وفحوص شكلية فقط. نسبة اجتياز الفحوص هي أسطر المودل التي اجتازت الفحص من مجموع الأسطر المرسلة إليه، وليست دقة الإجابات ولا تُدمج معها.

Figures from seen development questions, structural checks only. Check pass rate is model lines that passed the check out of lines sent to it; it is not answer accuracy and is not combined with it.

- أسطر المودل التي اجتازت الفحص من مجموع الأسطر المرسلة إليه · Model lines that passed the check out of lines sent to it: **77.0%** (117/152 lines)
- منها ما يختلف عن نص البند · Of those, differ from the clause: 30
- أسئلة مؤهلة · Eligible answers: 53 (27 bypass)
- أسطر أُرسلت إلى النموذج · Lines sent to the model: 152
- أسطر استُبدلت بنص البند · Lines replaced with clause text: 35 — word 28، logic 3، sentences 1، missing 2، markup 1
- أسطر محسوبة تبقى كما هي · Computed lines kept as they are: 6
- أسطر تبقى حرفيًا · Always-verbatim lines: 0
- وسيط أول رمز · Median first token: 37 ms (n=53)
- وسيط سرعة التوليد · Median generation speed: 95.7 tokens/s (n=53)
- وسيط زمن الإجابة كاملة · Median full answer time: 606 ms (n=53)
<!-- wording:end -->

## الترخيص والمصادر · Credits

- Model: LFM3-1.7B by Liquid AI, under the [LFM Open License v1.0](https://huggingface.co/onnx-community/LFM3-1.7B-ONNX/blob/65693412fd6c53fe9bddcebf5e0a99fa08f2a870/LICENSE). It permits educational use; commercial use above USD 10 million in annual revenue needs a separate licence.
- Browser runtime: transformers.js 4.3.2 (Apache-2.0) and ONNX Runtime Web (MIT), used in the browser. The library comes from its published npm package through jsDelivr, and it runs only if its SHA-256 matches the pinned value. The runtime is kept in `docs/vendor`.
- Typeface: Alexandria (SIL Open Font License 1.1), kept in `docs/fonts`.
