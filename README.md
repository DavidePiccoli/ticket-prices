# Ticket prices

Public transport prices in 52 European cities. The app reads them from here every time it opens: when you change a price on this page it changes on phones too, without updating the app.

## Check or change a price

You can do it from your phone.

1. Open the [list of prices](PRICES.md) and find the city.
2. Tap **open** to see the price on its official page.
3. Tap **edit** next to the city. If the price has changed, correct the number after `"price"`. For decimals use the dot: `1.80`.
4. Put today's date in `"checked"`, for example `"2027-01-05"`. Do it even if the prices were right: the app shows it at the bottom of the page as the date of the last check.
5. Tap **Commit changes** and confirm.

**An increase that has already been announced** is written with its date: `"price": [1.50, "2027-07-01", 2]` means 1.50 now and 2 from 1 July 2027. The app changes the price by itself on that day.

## What happens next

A program reads the file. If everything is fine, the price reaches the app within about ten minutes.

If there's a mistake, GitHub sends you an email. Open it to see what's wrong and on which line. In the meantime the app goes on showing the prices it had before.

A price that doubles or halves is stopped, because it's usually a typing mistake. If it's right, write the word **confirmed** in the description of the edit.

## The check every morning

A program looks at the official pages again. In the [list](PRICES.md), ✓ marks the prices it follows. When one of them has been missing from its page for two days, or another amount has taken its place, GitHub sends you an email: **Prices to check**.

The program never changes a price. You decide:

- if it has changed, correct it as explained above;
- if it's still right, just put today's date in `"checked"`.

The next morning the line disappears from the notice.

Some prices only have a page that may be out of date, like a piece of news: in the list they say **In part**. The program looks at them too, but it can't be sure. For these, and for the ones it can't follow at all, the notice reminds you to have a look every three months.

The program updates the exchange rates by itself.

## Prices without a ✓

The list says why next to each one. This is what you can do:

| Why | What to do |
|:--|:--|
| it's on a page that may be out of date | look for a page the company keeps up to date, and put its address in `watch` |
| that amount, or those words, aren't on the page | look for another official page that has the price, and put its address in `watch` |
| it's approximate, or free | put in `watch` some words of the page that will change when the price does |
| the website turns programs away, or asks them not to read the page | look for another official page: the airport, the tourist office and the railway company often have the same prices. Or ask the transport company for permission |
| the page doesn't open | wait a few days; if it goes on, look for another page |
| the page no longer exists | find the new one and correct `url` |

`watch` tells the program where to look, when it isn't enough to look for the price on the page the app opens:

```json
"watch": "https://www.example.com/fares"
"watch": {"link": "Price list"}
"watch": {"url": "https://www.example.com/fares", "text": ["Base rate € 1,21", "Per kilometre € 0,227"]}
"watch": {"url": "https://www.example.com/news/new-fares", "remind": 1}
```

1. The first one reads another page.
2. The second one follows the link with those words. It's useful for price lists in PDF, whose address changes every time.
3. The third one looks for those words instead of the price. It's useful when the page shows how a price is made up, or only a ticket whose price always changes on the same day as this one. If the price depends on the day, write both texts with a bar between them, `"Adult 4,00 EUR | Adult 3,00 EUR"`: one of the two is enough.
4. The fourth one is for a page that may be out of date, and asks you to have a look every three months.

Choose a page that the company keeps up to date, like a price list. News, press releases and files with a date in their name never change: the program would go on saying that everything is fine. If there's nothing else, use them with `"remind": 1`.

## How the program behaves

It says that it's a program, it reads the rules each website has written for programs (`robots.txt`) and follows them, and it opens one page at a time. If a website turns it away it stops there, and tries again the next day.

## What's in a city's file

| Field | What it contains |
|:--|:--|
| `name`, `country`, `alias` | the city, its country and other names people can search for |
| `cur` | the currency, if it isn't the euro |
| `ride`, `where` | what counts as one ride, where tickets are sold |
| `tap` | the contactless card: price of a ride, most you pay in a day (`cap`), in a week (`week`) and in a month (`month`) |
| `items` | the tickets: `rides` is the number of rides, `span` how long it lasts in days, or `"week"`, `"month"`, `"weekend"` |
| `air` | how to get to the airport |
| `free` | the city is free, until the day in `until` if there is one |
| `url` | the official page with that price; with `"unofficial": 1` it isn't an official page, and the app says so |
| `watch` | where the daily check looks for the price, if not on that page |
| `"about": 1` | the price is approximate |
| `doubt` | something to verify, which the app shows to its readers |

A new city also needs its drawing, which is inside the app: it only appears after an update of the app.

## Don't change

The apps people have already installed look for the prices at this address. If you rename this repository, make it private or change your GitHub username, they won't find them any more and will keep the last ones they downloaded.

## Your email

This page is public, and every edit carries the name of whoever made it. Before you start, on GitHub open **Settings**, then **Emails**, and turn on **Keep my email addresses private**: that way nobody sees your email.
