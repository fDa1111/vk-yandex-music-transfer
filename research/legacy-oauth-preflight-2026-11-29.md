# N03.05 — старый VK OAuth, собственный App ID и безопасная диагностика
Дата: 2026-11-29

## Что доказано

1. VKYS открывает `oauth.vk.ru`, а пользователь вручную копирует
   ссылку `blank.html#access_token=vk1.a…` обратно в сервис.
   В этой строке находится действительный пользовательский токен;
   передавать его третьим лицам опасно. Данные токена НЕ включаются
   в этот файл и НЕ используются в тестировании.
2. Наш сайт использует новый VK ID (Authorization Code + PKCE) с
   App ID `54930018`; `audio.get` ранее вернул VK API error 3.
3. Общедоступный материал об интеграциях описывает новые VK web apps
   как OAuth 2.1 и считает создание нового OAuth 2.0 Web App
   недоступным:
   https://cogis.dataeast.com/docs/ru/13/installation_and_config/Ustanovka_i_nastrojka_CoGIS_Portal/Nastrojka_i_nastrojka_CoGIS_Portal/index.html
   Это сторонняя документация, не решение VK для нашего App ID.

## Проба собственного App ID без пользовательской сессии

GitHub Actions:
https://github.com/fDa1111/vk-yandex-music-transfer/actions/runs/46247620208

Анонимный запрос к `oauth.vk.ru/authorize` с
`client_id=54930018`, `scope=audio,offline`,
`response_type=token`, `redirect_uri=https://oauth.vk.ru/blank.html`:
- HTTP 401
- error: `invalid_request`
- error_description: `Security Error`
- никаких редиректов

ЭТО НЕ авторизованный тест и **не** доказывает невозможность входа:
Cloudflare/GitHub Actions IP, антибот, отсутствие cookies и
особенности OAuth-клиента остаются неразделёнными.
Нет основания внедрять legacy implicit OAuth как работающий.

## Новая безопасная помощь пользователю

Сайт `/oauth-inspector.html` — автономная HTML/JS страница
со статическим кодом, без API, аналитики и передачи введённого URL.
Принимает **только** исходную ссылку `/authorize` или
`/oauth2/auth` до входа и показывает:
- домен авторизации;
- client_id (публичный);
- scope (публичные запрашиваемые права);
- response_type;
- домен redirect_uri (без query).

Значения `code`, `access_token`, `refresh_token`, `device_id`,
`id_token` и другие секреты **не принимаются**.
Страница `/blank.html` и любые фрагменты `#...` отклоняются.
Параметр `state` из PRELOGIN ссылки игнорируется и никогда не
попадает в вывод. Ввод очищается после нажатия кнопки.

Тест: `node docs/oauth-inspector.test.mjs` запускается в
GitHub Pages Actions. Это проверка логики, но не тест реального
VKYS authorization URL.

## Неизвестное

- настоящий OAuth `client_id` VKYS;
- реальный `scope` и согласованные аудиоправа;
- может ли собственное новое приложение получить такую же авторизацию;
- серверные методы, которыми VKYS пользуется после выдачи vk1.a токена.

Следующий проверяемый факт — безсекретные параметры исходной страницы
VKYS **до логина**, а не токен из URL после логина.
