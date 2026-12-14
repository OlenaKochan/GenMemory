// Server-side translation of user-facing messages.
// Route code throws readable English messages; the error handler translates them into the
// language the client asked for (Accept-Language: uk | en). English is used as the key, so the
// code stays readable and every message has a guaranteed English fallback.

const UK = {
  // generic / error handler
  'This record already exists.': 'Такий запис уже існує.',
  'A related record could not be found.': 'Пов’язаний запис не знайдено.',
  'Some of the values are not valid (check the dates).': 'Деякі значення некоректні (перевірте дати).',
  'One of the dates is not valid.': 'Одна з дат некоректна.',
  'One of the dates is out of range.': 'Одна з дат поза допустимим діапазоном.',
  'This API endpoint does not exist.': 'Такої адреси API не існує.',
  'The request contains an invalid id.': 'Запит містить некоректний ідентифікатор.',
  'The file is too large (max 20 MB).': 'Файл завеликий (максимум 20 МБ).',
  'The upload could not be processed.': 'Не вдалося обробити завантаження.',
  'The request body is not valid JSON.': 'Некоректний формат запиту.',
  'Something went wrong on our side. Please try again.': 'На сервері сталася помилка. Спробуйте ще раз.',
  'Please check the form.': 'Перевірте заповнення форми.',
  'The database is temporarily unavailable. Please try again in a moment.': 'База даних тимчасово недоступна. Спробуйте трохи згодом.',
  'Not found.': 'Не знайдено.',

  // auth / session
  'Please log in to continue.': 'Увійдіть, щоб продовжити.',
  'Your session has expired. Please log in again.': 'Ваш сеанс завершився. Увійдіть знову.',
  'Your session has ended. Please log in again.': 'Ваш сеанс завершено. Увійдіть знову.',
  'You do not have permission to do this.': 'У вас немає прав на цю дію.',
  'Password must be at least 8 characters.': 'Пароль має містити щонайменше 8 символів.',
  'Password must be at most 72 characters.': 'Пароль має містити не більше 72 символів.',
  'First name is required.': 'Вкажіть ім’я.',
  'Last name is required.': 'Вкажіть прізвище.',
  'Enter a valid email address.': 'Введіть правильну адресу електронної пошти.',
  'Enter a real date of birth.': 'Вкажіть справжню дату народження.',
  'Choose a gender option.': 'Оберіть стать.',
  'Passwords do not match.': 'Паролі не збігаються.',
  'Enter your password.': 'Введіть пароль.',
  'An account with this email already exists.': 'Обліковий запис із такою адресою вже існує.',
  'Incorrect email or password.': 'Неправильна електронна пошта або пароль.',
  'Enter your current password.': 'Введіть поточний пароль.',
  'Your current password is incorrect.': 'Поточний пароль неправильний.',
  'Incorrect password.': 'Неправильний пароль.',
  'Choose an image to upload.': 'Оберіть зображення для завантаження.',

  // validation helpers
  'Use the format YYYY-MM-DD.': 'Використовуйте формат РРРР-ММ-ДД.',
  'This date does not exist.': 'Такої дати не існує.',

  // trees and access
  'Give the tree a name.': 'Вкажіть назву дерева.',
  'This person is not in the tree.': 'Цієї особи немає в дереві.',
  'Too many settings.': 'Забагато налаштувань.',
  'You cannot change your own role.': 'Не можна змінити власну роль.',
  'This member was not found.': 'Учасника не знайдено.',
  'Only the owner can remove members.': 'Видаляти учасників може лише власник.',
  'The owner cannot leave their own tree.': 'Власник не може вийти з власного дерева.',
  'This family tree was not found.': 'Родинне дерево не знайдено.',
  'Only the tree owner can do this.': 'Це може зробити лише власник дерева.',
  'You have view-only access to this tree.': 'У вас доступ до цього дерева лише для перегляду.',
  'One of the selected people is not in this tree.': 'Однієї з вибраних осіб немає в цьому дереві.',
  'This person was not found.': 'Особу не знайдено.',
  'This event was not found.': 'Подію не знайдено.',
  'This file was not found.': 'Файл не знайдено.',
  'This photo was not found.': 'Фото не знайдено.',
  'This relationship was not found.': 'Зв’язок не знайдено.',
  'This invitation was not found.': 'Запрошення не знайдено.',

  // persons and family rules
  'Date of death must be after date of birth.': 'Дата смерті має бути пізніше за дату народження.',
  'Dates cannot be in the future.': 'Дати не можуть бути в майбутньому.',
  'You can add a parent, a child or a partner. Siblings appear automatically from shared parents.':
    'Можна додати одного з батьків, дитину або партнера. Брати й сестри з’являються автоматично за спільними батьками.',
  'Choose an existing person or enter a new one.': 'Оберіть наявну особу або введіть нову.',
  'This person is the centre of the tree. Choose another root person before deleting.':
    'Ця особа — центр дерева. Перед видаленням оберіть іншу центральну особу.',
  'The selected person is not in this tree.': 'Вибраної особи немає в цьому дереві.',
  'A person cannot be their own parent.': 'Особа не може бути власним батьком чи матір’ю.',
  'This parent–child relationship already exists.': 'Такий зв’язок «батьки — дитина» вже існує.',
  'This person is already recorded as the other person’s child.': 'Ця особа вже записана як дитина іншої.',
  'This person already has two parents.': 'Ця особа вже має двох батьків.',
  'Partners cannot also be parent and child.': 'Партнери не можуть бути одночасно батьком і дитиною.',
  'This would create a loop: the child is already an ancestor of the parent.': 'Це створило б замкнене коло: дитина вже є предком цього з батьків.',
  'A parent must be born before their child.': 'Батько чи мати мають народитися раніше за дитину.',
  'A parent must be at least 10 years older than their child.': 'Батько чи мати мають бути щонайменше на 10 років старшими за дитину.',
  'The child is born more than a year after this parent’s death.': 'Дитина народилася більш ніж через рік після смерті цього з батьків.',
  'A person cannot be their own partner.': 'Особа не може бути власним партнером.',
  'These two people are already partners.': 'Ці двоє вже є партнерами.',
  'A person cannot be the partner of their own ancestor or descendant.': 'Особа не може бути партнером свого предка чи нащадка.',
  'Siblings cannot be recorded as partners.': 'Брата й сестру не можна записати як партнерів.',
  'The second parent must be a partner of the first parent.': 'Другий з батьків має бути партнером першого.',

  // events
  'Choose an event type.': 'Оберіть тип події.',

  // media
  'Choose at least one file to upload.': 'Оберіть хоча б один файл.',
  'The list of tagged people is not valid.': 'Некоректний список позначених людей.',

  // invitations
  'Enter a valid email address or leave the field empty.': 'Введіть правильну адресу або залиште поле порожнім.',
  'Only the tree owner can invite editors.': 'Запрошувати редакторів може лише власник дерева.',
  'This invitation link is not valid.': 'Це посилання-запрошення недійсне.',
  'This invitation has already been used.': 'Цим запрошенням уже скористалися.',
  'This invitation has expired.': 'Термін дії запрошення минув.',
  'This invitation was declined.': 'Це запрошення відхилено.',
  'Open invitation links cannot be declined.': 'Відкрите посилання-запрошення не можна відхилити.',
  'This invitation was sent to a different email address.': 'Це запрошення надіслано на іншу адресу.',

  // restoration
  'This restoration was not found.': 'Реставрацію не знайдено.',
  'Choose a photo to restore.': 'Оберіть фото для реставрації.',
  'Only a finished photo can be processed further.': 'Далі можна обробляти лише готове фото.',
  'The AI restoration service is not running. Start it and try again.': 'Сервіс AI-реставрації не запущено. Запустіть його й спробуйте ще раз.',
  'The restoration has not finished yet.': 'Реставрацію ще не завершено.',
  'Only photos can be processed with AI.': 'AI може обробляти лише фотографії.',
  'This image could not be read.': 'Не вдалося прочитати це зображення.',
  'This AI model is not installed yet. Run download_weights.py in the ai-service folder.': 'Цю AI-модель ще не встановлено. Запустіть download_weights.py у папці ai-service.',
  'Choose one of the animation types.': 'Оберіть один із типів анімації.',
  'Videos can be viewed and downloaded here, but not saved to Photos.': 'Відео можна переглянути й завантажити тут, але не зберегти у Фотографії.',
};

// Messages with a variable part: [regex, Ukrainian template with $1…]
const UK_PATTERNS = [
  [/^"(.+)" is not a supported file type\.$/, '«$1» — непідтримуваний тип файлу.'],
  [/^Maximum (\d+) characters\.$/, 'Максимум $1 символів.'],
];

/** 'uk' or 'en' from the Accept-Language header (the client sends exactly one of them). */
export function requestLanguage(req) {
  return req.acceptsLanguages('uk', 'en') === 'uk' ? 'uk' : 'en';
}

export function translateMessage(message, lang) {
  if (lang !== 'uk' || typeof message !== 'string') return message;
  if (UK[message]) return UK[message];
  for (const [pattern, template] of UK_PATTERNS) {
    if (pattern.test(message)) return message.replace(pattern, template);
  }
  return message;
}

/** Translates every value of a { field: message } object. */
export function translateDetails(details, lang) {
  if (!details || typeof details !== 'object') return details;
  return Object.fromEntries(Object.entries(details).map(([k, v]) => [k, translateMessage(v, lang)]));
}
