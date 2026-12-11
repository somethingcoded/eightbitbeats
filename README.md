# eightbitbeats

A collaborative beat and melody sequencer: up to eight people each claim a track, pick an instrument
and build a loop together in real time. Built by somethingCoded() for Node Knockout 2011.

Live at https://eightbitbeats.com

## Run it

```sh
npm install
npm start            # http://127.0.0.1:7777
```

`PORT` and `HOST` change where it listens. `/healthz` answers `ok` with the user count.
The admin kick (`admindc`) only works when `ADMIN_PASSWORD` is set.
