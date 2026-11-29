# N03.03 — VK ID «Как получить токен» vs Music Transfer (2026-11-29)

## Источник
6.83-секундная запись экрана пользователя с открытой официальной документацией
`id.vk.ru`, раздел «Как получить токен». На записи **не** VKYS и **не**
страница пользовательского согласия для VKYS.

## Что видно в записи
- VK ID описывает два варианта Authorization Code Flow с PKCE:
  1. Backend получает одноразовый authorization code и обменивает его на токены;
  2. frontend при наличии PKCE выполняет обмен через SDK.
- Для frontend-варианта указан `VKID.Auth.exchangeCode(code, device_id)`.
- Для backend-варианта указан endpoint `id.vk.ru/oauth2/auth` с
  `grant_type=authorization_code`.
- В примере OAuth-ответа поля `access_token`, `refresh_token`,
  `token_type`, `expires_in`, `user_id`, `id_token`,
  `scope: "email phone"`. Пример **не содержит** право `audio`.

## Сверка с кодом проекта
В `docs/app.js`, функции `connectVK()` и `vkCallback()`:
- создаются криптографически случайные `state` и `codeVerifier`;
- вызывается `SDK.Auth.login()`;
- callback проверяет `state` и `device_id`;
- выполняется `SDK.Auth.exchangeCode(code,deviceId,verifier)`;
- `scope` сейчас задан как пустая строка `''`.

**Вывод:** наш сайт уже использует описанный в видео *frontend code-exchange*
вариант с PKCE. Перевод кода авторизации на Worker может улучшить
контроль времени жизни токенов и серверную архитектуру, но не предоставит
отсутствующие права на `audio.get`.

Реальный VK API после входа возвращал `VK API 3 Unknown method passed`.
Нельзя приписывать VKYS тот же OAuth client ID или `scope`, пока
не увидим несекретные параметры его consent screen или официальное
подтверждение владельца.

## Решающее следующее исследование
Получить скриншот **первого экрана авторизации именно внутри VKYS Telegram Mini App**
до подтверждения доступа. Извлечь только:
- домен авторизации (`id.vk.ru`, `oauth.vk.com` и т.д.);
- публичный идентификатор VK-приложения, если виден;
- список запрашиваемых прав (`scope`) и название приложения.

Не публиковать `code`, `state`, `access_token`, `refresh_token`,
`device_id`, cookies или полную ссылку после авторизации.
