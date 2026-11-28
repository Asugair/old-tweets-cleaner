# Old Tweets Cleaner

**سكربت مجاني يحذف تغريداتك القديمة من متصفحك باستخدام أرشيف حسابك على X، مع احترام حدود المعدل واستئناف تلقائي.**
**A free browser-console script that deletes your own old tweets using your X archive, with rate-limit handling and automatic resume.**

[العربية](#العربية) · [English](#english)

---

## العربية

سكربت يحذف **تغريداتك أنت** القديمة، أي ما قبل تاريخ تحدده، باستخدام أرشيف حسابك على X. يشتغل في الـ Console داخل متصفحك وبجلسة دخولك، ولا يتواصل مع أي جهة غير x.com.

### الاستخدام

1. اطلب أرشيف حسابك: الإعدادات ← حسابك ← تنزيل أرشيف بياناتك.
2. افتح x.com من الكمبيوتر وسجّل دخولك. افتح الـ Console بالضغط على `F12` واكتب `allow pasting` ثم Enter.
3. الصق محتوى [`old-tweets-cleaner.js`](old-tweets-cleaner.js) كاملاً واضغط Enter. يظهر شريط أزرق أعلى الصفحة.
4. اختر ملفات التغريدات من الأرشيف: `tweet-headers.js` و/أو `tweets*.js`. يمكنك اختيار عدة ملفات معاً، والتكرار بينها يُزال.
5. حدّد التاريخ (يُحذف ما قبله فقط)، واضغط **Preview** وراجع الأرقام، ثم جرّب `Max this run = 500` قبل التشغيل الكامل.
6. اضغط **Start**، ثم OK على مربع التأكيد، واترك التبويب ظاهراً والجهاز مستيقظاً.

### ما يجب أن تعرفه

- في تجربتي، تسمح X بحوالي **200 حذفة كل 15 دقيقة**. السكربت يقرأ حدود المعدل من ردود X وينتظر وحده، فعشرات الآلاف من التغريدات تحتاج أياماً.
- **الحذف لا رجعة فيه.** احتفظ بنسخة من الأرشيف.
- **الأتمتة قد تعرّض الحساب للتقييد أو القفل.** استخدمه على مسؤوليتك.
- الإعجابات (Likes) لا تُحذف.
- التغريدات التي كتبتها بعد تاريخ إنشاء الأرشيف غير موجودة فيه، فلن تُحذف.
- تغريدات قليلة (غالباً ريتويتات لحسابات موقوفة) قد يرفض X حذفها. تُسجَّل كفاشلة وتُعاد محاولتها في التشغيل التالي.

### كيف يعمل

- يستخرج الوقت من رقم كل تغريدة، ويحذف من الأقدم إلى الأحدث.
- يحفظ آخر رقم عالجه مرتبطاً بحسابك، فيكمل من مكانه بعد تحديث الصفحة حتى لو اخترت ملفات أو تاريخاً مختلفاً. إذا ضاع التقدم المحفوظ (مثلاً بتنظيف بيانات المتصفح)، اكتب في خانة **Resume after id or skip first N** رقماً قصيراً N لتخطي أول N تغريدة، وقيمته = عدد التغريدات في القائمة (من Preview) ناقص عدد التغريدات المتبقية في حسابك، ثم أنقص منه ألفاً للأمان. X تردّ بنجاح على تغريدة محذوفة مسبقاً، فلا يمكن للسكربت اكتشافها. إذا ضاع التقدم المحفوظ، يبحث عن مكان توقفه بحوالي 17 طلباً بدل إعادة الفحص من البداية. وتوجد خانة **Resume after id** للاستئناف يدوياً.
- سجل أحداث ظاهر تحت الشريط (الانتظارات، التقدم، الأخطاء) لا يمسحه Preview.
- يتوقف فوراً وبرسالة واضحة إذا رفضت X الجلسة، أو علّمت النشاط كآلي، أو غيّرت المعرّف الداخلي لطلب الحذف.

### قيود معروفة

X تستخدم واجهة داخلية غير موثقة، وقد تغيّر المعرّف `QUERY_ID` في أي وقت. إذا ظهر لك `X rejected the DeleteTweet query id`، افتح Issue.

---

## English

A script that deletes **your own** old tweets, everything before a cutoff date, using your X data archive. It runs in the browser console inside your own logged-in session and talks only to x.com.

### Usage

1. Request your archive: Settings > Your account > Download an archive of your data.
2. Open x.com on a computer and log in. Open the console (`F12`), type `allow pasting`, press Enter.
3. Paste the whole of [`old-tweets-cleaner.js`](old-tweets-cleaner.js) and press Enter. A blue bar appears at the top of the page.
4. Choose the tweet files from the archive: `tweet-headers.js` and/or `tweets*.js`. You can select several files at once, duplicates are removed.
5. Set the cutoff date (only tweets before it are deleted), press **Preview** and check the numbers, then try `Max this run = 500` before a full run.
6. Press **Start**, confirm, and keep the tab visible and the computer awake.

### Things to know

- In my testing X allowed about **200 deletions per 15 minutes**. The script reads rate limit information from X's responses and waits by itself, so tens of thousands of tweets take days.
- **Deletion cannot be undone.** Keep a copy of your archive.
- **Automation can get an account limited or locked.** Use at your own risk.
- Likes are not deleted.
- Tweets posted after the archive was generated are not in it, so they are not deleted.
- A few tweets (usually retweets of suspended accounts) may be refused by X. They are recorded as failed and retried on the next run.

### How it works

- The timestamp is derived from each tweet id. Tweets are deleted oldest first.
- The last processed id is saved per account, so it resumes after a page reload even if you pick different files or another date. If saved progress is lost (e.g. browser data cleared), type a short number N in **Resume after id or skip first N** to skip the first N tweets: N = tweets in the list (from Preview) minus tweets still on your profile, minus about 1000 for safety. X answers success for an already deleted tweet, so the script cannot detect them. If the saved progress is lost, it finds where it stopped with about 17 requests instead of re-checking from the start. A **Resume after id** field allows manual resume.
- An event log under the bar (waits, progress, errors) is not cleared by Preview.
- It stops immediately with a clear message if X rejects the session, flags the activity as automated, or changes the internal query id of the delete request.

### Known limitation

X uses an undocumented internal API and may change `QUERY_ID` at any time. If you see `X rejected the DeleteTweet query id`, please open an issue.

---

## Credits and license

Approach based on [lucahammer/tweetXer](https://github.com/lucahammer/tweetXer). This is an independent implementation with a date cutoff, resume logic and rate limit handling.

Released under the [MIT License](LICENSE). Not affiliated with X Corp.
