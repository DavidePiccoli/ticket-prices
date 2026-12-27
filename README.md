# Ticket prices

Public transport prices and ticket rules in 52 European cities. The app reads them from here every time it opens: when you change something on this page it changes on phones too, without updating the app.

## Check or change a price or a rule

You can do it from your phone.

1. Open the [list of prices and rules](PRICES.md) and find the city.
2. Look at the last column of its table: for each ticket it says what you need to check, and why the program can't do it. Tap the price to open its page. The first time compare the rows with ✓ too.
3. Tap **edit** next to the city and correct what has changed:
   - a price is the number after `"price"`. For decimals use the dot: `1.80`;
   - a rule is a text. The one after `"note"` belongs to a ticket: how long it lasts, transfers, who can buy it. `"ride"` says what counts as one ride, `"where"` where tickets are sold.
4. Put today's date in `"checked"`, for example `"2027-01-05"`. Do it even if everything was right: the app shows it at the bottom of the page as the date of the last check.
5. Tap **Commit changes** and confirm.

**An increase that has already been announced** is written with its date: `"price": [1.50, "2027-07-01", 2]` means 1.50 now and 2 from 1 July 2027. The app changes the price by itself on that day.

**If a ticket is now good for more or fewer rides or days**, correct `"rides"` or `"span"` too: the app works out the cheapest ticket with those two numbers, not with the words.

## What happens next

A program reads the file. If everything is fine, the change reaches the app within about ten minutes.

If there's a mistake, GitHub sends you an email. Open it to see what's wrong and on which line. In the meantime the app goes on showing what it had before.

A price that doubles or halves is stopped, because it's usually a typing mistake. If it's right, write the word **confirmed** in the description of the edit.

## The daily check

Once a day a program looks at the official pages again. GitHub starts it early in the morning, but it can be some hours late. The [list](PRICES.md) says at the top when it last did it. The program looks for:

- the prices;
- how long a ticket lasts and the amounts written in its rule, like 100 minutes or €3;
- what the page says about transfers, if it says it next to the ticket.

If something has been missing from its page for two days, or something else has taken its place, GitHub sends you an email. In the table of that city it's marked **Check now**. The program never changes a price by itself: you decide.

### When a price has changed

The email is called **New prices: yes or no?** For each ticket it has the price in the app, the new one and the link to the official page. Open the page, check, and reply to the email:

- `yes` accepts all the new prices, `no` rejects them all. `sì` works too;
- to choose, write the numbers: `yes 1 3, no 2`.

You can also write the same words under the notice on GitHub. Another email tells you what has been done.

- **The prices you accept** are written in the file of the city by the program. The app has them within about ten minutes.
- **The ones you reject** stay as they are, and you aren't asked again. If the right price is another one, correct it as explained above. If the price in the app isn't on the official page any more, the program can't follow it: the [list](PRICES.md) tells you to check it by hand.
- **If a new price is right but starts later**, reply on that day. Nothing changes until you reply.

Only the owner of this repository and the people they have invited can decide: what anybody else writes doesn't count. Replies are public, like the rest of this page, so write only those words.

### When somebody has to have a look

The email is called **Prices to check**. It arrives when:

- a price has gone and the program can't read the new one, because the page has been written in another way or the price is worked out from others;
- a part of a rule has gone;
- a day written in a rule has passed, like “Until 31 December 2026”: that rule needs to be written again;
- a page no longer exists.

If something has changed, correct it as explained above. If it's still right, just put today's date in `"checked"`. The next day the line disappears from the notice.

### What the program can't check

It's in the last column of the tables, each thing with its reason:

- a few prices. Every three months the notice reminds you of them;
- how long some tickets last, some amounts and some transfers, because the official page is closed to programs or doesn't say it clearly. Once a year is enough;
- everything about the airport and who can use a ticket, because every website writes it in its own way. Once a year is enough.

When a price changes, read the rule of that ticket again too: the two often change together.

The program updates the exchange rates by itself.

## When the program can't check a price

You can leave it as it is and check it yourself, or help the program find it:

| What the list says | What you can do |
|:--|:--|
| The official page doesn't let programs in, or asks programs not to read it | look for another official page, and put its address in `watch`: the airport, the tourist office and the railway company often have the same prices. Or ask the transport company for permission |
| The official page doesn't open for the program | wait a few days; if it goes on, look for another page |
| The official page no longer exists | find the new one and correct `url` |
| The program can't find this price on the official page | look for another official page that has it, and put its address in `watch` |
| It may be out of date | look for a page the company keeps up to date, and put its address in `watch` |
| It's approximate, so there's no exact price to look for | put in `watch` some words of the page that will change when the price does |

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
| `ride`, `where` | the rules of the city: what counts as one ride, where tickets are sold |
| `note` | the rule of a ticket: how long it lasts, transfers, who can buy it |
| `tap` | the contactless card: price of a ride, most you pay in a day (`cap`), in a week (`week`) and in a month (`month`) |
| `items` | the tickets: `rides` is the number of rides, `span` how long it lasts in days, or `"week"`, `"month"`, `"weekend"`. The app uses these two for its calculations |
| `air` | how to get to the airport |
| `free` | the city is free, until the day in `until` if there is one |
| `url` | the official page with that price; with `"unofficial": 1` it isn't an official page, and the app says so |
| `watch` | where the daily check looks for the price, if not on that page |
| `"about": 1` | the price is approximate |
| `doubt` | something that isn't certain: the app shows it to its readers as **Worth checking** |

A new city also needs its drawing, which is inside the app: it only appears after an update of the app.

## Don't change

The apps people have already installed look for the prices at this address. If you rename this repository, make it private or change your GitHub username, they won't find them any more and will keep the last ones they downloaded.

## The emails

The notices go to the owner of this repository. If you help with it and want them too, open it on GitHub and choose **Watch**, **Custom**, **Issues**.

They come from `notifications@github.com`, and Gmail often puts them under **Updates**. To try them, open [Send a test email](../../actions/workflows/email.yml) and tap **Run workflow**: you get an email with two made-up prices. Reply to it like to a real one: nothing changes in the app.

Reply from the address the email arrives at, otherwise GitHub may not recognise you.

## Keep your address private

This page is public, and every edit carries the name of whoever made it. Before you start, on GitHub open **Settings**, then **Emails**, and turn on **Keep my email addresses private**: that way nobody sees your email.
