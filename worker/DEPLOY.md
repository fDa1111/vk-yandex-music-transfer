# Публикация Music Bridge API без установки программ

Этот Worker нужен для запросов к VK Audio API и Яндекс Музыке.
GitHub Pages публикует только интерфейс и не выполняет серверные запросы.

## Шаг 1 — подключи Cloudflare

Зарегистрируйся на https://dash.cloudflare.com/ (если аккаунта ещё нет).
Открой **Workers & Pages** и создай/подтверди поддомен workers.dev.

## Шаг 2 — настрой безопасные секреты GitHub

В Cloudflare открой **My Profile → API Tokens → Create Token**.
Выбери шаблон **Edit Cloudflare Workers** и ограничь его только своим аккаунтом.
Скопируй API token, не отправляй его ни в чат, ни в файлы репозитория.

В панели Cloudflare скопируй Account ID (он доступен в панели аккаунта).

Открой GitHub:
https://github.com/fDa1111/vk-yandex-music-transfer/settings/secrets/actions

Нажми **New repository secret** и добавь:
- `CLOUDFLARE_API_TOKEN` — твой токен Cloudflare (секретный);
- `CLOUDFLARE_ACCOUNT_ID` — идентификатор аккаунта.

## Шаг 3 — автоматическая публикация

Открой:
https://github.com/fDa1111/vk-yandex-music-transfer/actions/workflows/worker-deploy.yml

Выбери **Run workflow**, ветку `main`, затем кнопку запуска.
Скрипт проверит JavaScript и опубликует API по адресу, который напечатает Wrangler.
Адрес вида `https://music-bridge-api.<твой-subdomain>.workers.dev`.

На сайте Музыкального моста открой **Настройка подключения**,
вставь адрес Worker в поле **URL Cloudflare Worker**, сохрани и нажми **Проверить API**.

### Шаг 4 — Яндекс Музыка

Для подключения Яндекса создаётся отдельное OAuth-приложение. Его
`YA_CLIENT_ID` и `YA_CLIENT_SECRET` должны быть добавлены в **Cloudflare Worker Settings → Variables and Secrets** как секреты (никогда в GitHub-код).
Настройка по коду устройства зависит от прав зарегистрированного приложения.

### Ограничения ВК

Успешный VK ID OAuth позволяет войти на сайт, но это **не подтверждение** доступа к аудиозаписям.
Проверить нужно отдельно через кнопку «Получить из ВК».
Методы `audio.get` и `audio.getPlaylists` могут вернуть ошибку
доступа: обычный VK ID токен не гарантирует право `audio`.
Без такого права автоматическое чтение музыкальной коллекции невозможно
через официальный API этого приложения.

### Безопасность

- Не отправляй токены API, пароли или секреты в чат.
- Cloudflare API token и Account ID используются только в GitHub Actions.
- OAuth-токены пользователей не должны записываться в GitHub или GitHub Actions.
- Перед массовым переносом проверь 20 совпадений в Яндекс Музыке.
