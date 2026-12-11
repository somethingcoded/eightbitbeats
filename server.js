var http = require('http'),
    fs = require('fs'),
    vm = require('vm'),
    express = require('express'),
    { Server } = require('socket.io');

var port = Number(process.env.PORT) || 7777;
var host = process.env.HOST || '127.0.0.1';
// the admin kick ('admindc') only works when ADMIN_PASSWORD is set
var adminPassword = process.env.ADMIN_PASSWORD || null;

var app = express();
var server = http.createServer(app);
var io = new Server(server, { maxHttpBufferSize: 64 * 1024 });

app.get('/healthz', function(req, res) {
    res.type('text').send('ok ' + Object.keys(users).length + ' users\n');
});
app.get('/favicon.ico', function(req, res) {
    res.sendFile(__dirname + '/favicon.ico');
});
app.use('/media', express.static(__dirname + '/media'));
app.use('/', express.static(__dirname + '/templates/'));
app.use(function(req, res) {
    res.status(404).sendFile(__dirname + '/templates/404.html');
});

server.listen(port, host);
console.log("      `,,,,,    ,,,          ,,     ,,`              ,,,                                    `,,                    \n      `....,    ,.,          ..     ,.`              ,.,                                    `..                    \n      `::::,    ,.,          ::     ,.`              ,.,                                    `..                    \n    ,,,    `,,  ,,,,,,,,         ,,,,,,,,            ,,,,,,,,       ,,,,,       :,,,,,,:  ,,,,,,,,    :,,,,,,:     \n    ,,,    `,,  ,,,,,,,,         ,,,,,,,,            ,,,,,,,,       ,,,,,       :,,,,,,:  ,,,,,,,,    :,,,,,,:     \n      `::::,    ,,,     ::`  ::     ,,`              ,,,    `::  ,::  ,,,::`  ::     :,:    `,,     ::,,:          \n      `,,,,,    ,,,     ,,`  ,,     ,,`              :,,    `,,  ,,,  ,,,,,`  ,,     :,:    `,,     ,,,,:          \n      `::::,    ,,:     ,,`  ,,     ,,`              :,,    `,,  ,,:  ,::::`  ,,     :,:    `,,     :::::          \n    ::,    `::  ,::     ::`  ::     ::`              ::,    `::  ,::::`       ::     :::    `::          :::::     \n    ::,    `::  ,::     ::`  ::     ::`              ::,    `::  ,::::`       ::     :::    `::          :::::     \n      `::::,    ,:::::::     ::       ,::            :::::::,       :::::       ::::::::       ::,  :::::::        \n      `::::,    ,:::::::     ::       ,::            :::::::,       :::::       ::::::::       ::,  :::::::        \n      `::::,    ,:::::::     ::       ,::            :::::::,       :::::       ::::::::       ::,  :::::::        \n");
console.log('eightbitbeats.com! Listening on http://' + host + ':' + port);

//--- What players may send: the page's own instruments and avatars, escaped text ---

// the same list the page uses (media/scripts/instruments.js sets the global instrumentsList)
var instrumentsByName = (function() {
    var sandbox = {};
    vm.runInNewContext(fs.readFileSync(__dirname + '/media/scripts/instruments.js', 'utf8'), sandbox);
    var byName = {};
    sandbox.instrumentsList.forEach(function(inst) { byName[inst.name] = inst; });
    return byName;
})();

function knownInstrument(instrument) {
    var name = instrument && instrument.name;
    if (typeof name !== 'string' || !Object.prototype.hasOwnProperty.call(instrumentsByName, name)) return null;
    return JSON.parse(JSON.stringify(instrumentsByName[name]));
}

function htmlEscape(text) {
    return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#039;');
}

function safeAvatar(avatar) {
    return (typeof avatar === 'string' && /^media\/images\/avatar-[a-z0-9]+\.png$/.test(avatar)) ? avatar : 'media/images/avatar-1.png';
}

var TRACK_COUNT = 8;
var STEP_COUNT = 64;
var users = {};
var tracks = {};
for(var i = 0; i < TRACK_COUNT; i++) {
    var trackID = 'track' + i
    tracks[trackID] = {
        instrument:null,
        user:null,
        steps:[],
        timestamp: null,
        clearSteps: function() {
            for (var sCnt=0; sCnt < STEP_COUNT; sCnt++) {
                this.steps[sCnt] = {'notes': []};
            }
        }
    };
    for(var j = 0; j < STEP_COUNT; j++) {
        tracks[trackID].steps[j] = {'notes': []};
    }
}
tracks.getClaimed = function() {
    var trackID;
    var claimedTracks = {};
    for(var i = 0; i < TRACK_COUNT; i++) {
        trackID = 'track' + i;
        if (tracks[trackID].user != null) {
            claimedTracks[trackID] = tracks[trackID];
        }
    }
    return claimedTracks;
};

tracks.releaseClaimed = function(userSocket) {

    // clear ownership of track if we own one
    if (userSocket.track != null) {
        tracks[userSocket.track].user = null;
        tracks[userSocket.track].instrument = null;
        tracks[userSocket.track].clearSteps();
        userSocket.broadcast.emit('release', {'trackID': userSocket.track});
        userSocket.track = null;
    }
};

function disconnectUser(userSocket, data) {
    tracks.releaseClaimed(userSocket);
    if (userSocket.username != null && users[userSocket.username] != undefined) {
        console.log(userSocket.username + ' logged out!');
        delete users[userSocket.username];
    }
}

io.on('connection', function(socket) {

    // a malformed message from one player must not take the server down for everyone
    var on = socket.on.bind(socket);
    socket.on = function(event, handler) {
        return on(event, function() {
            try {
                handler.apply(this, arguments);
            } catch (e) {
                console.log('ignored bad ' + event + ' from ' + socket.id + ': ' + e.message);
            }
        });
    };

    //----------- LOGIN ------------
    socket.on('login', function(data) {

        // add double username check
        if (!data || typeof data.name !== 'string' || !/^[a-zA-Z0-9_]{3,16}$/.test(data.name)) {
            socket.emit('err', {'msg': "Please choose a username that's alphanumeric and up to 16 characters long. Underscores are ok too."});
            return;
        }
        else if (Object.prototype.hasOwnProperty.call(users, data.name)) {
            socket.emit('err', {'msg': "Sorry, but that username is already being used by someone"});
            return;
        }

        if (socket.username == null) {
            socket.username = data.name;
            socket.avatar = safeAvatar(data.avatar);
            users[data.name] = data.name;

            // sync new user's tracks
            socket.emit('sync', {'tracks': tracks.getClaimed(), 'user': {'name': socket.username, 'avatar': socket.avatar}});
            console.log(data.name + ' logged in!');
        }
    });

    //----------- SYNC ------------

    socket.on('sync', function(data) {
        socket.emit('sync', tracks.getClaimed());
    });

    //----------- DISCONNECT ------------
    socket.on('disconnect', function(data) {
        disconnectUser(socket, data);
    });

    //----------- CHANGE ------------

    socket.on('change', function(data) {
         // Takes in changes to a step in a track
         // {track: 'track1', step: 3, notes: [0,0,0,...]}

          var step = data && data.step;
          var notes = data && data.notes;
          if (socket.track == null || data.track !== socket.track) return;
          if (!Number.isInteger(step) || step < 0 || step >= STEP_COUNT) return;
          if (!Array.isArray(notes) || notes.length > 32 ||
              !notes.every(function(n) { return typeof n === 'number' || typeof n === 'boolean'; })) return;
          tracks[socket.track].steps[step].notes = notes;
          socket.broadcast.emit('change', {'track': socket.track, 'step': step, 'notes': notes});
    });

    //----------- CLAIM ------------

    socket.on('claim', function(data) {
        if (socket.username == null) return;  // log in first
        // only the page's own instruments, and the name and avatar this player logged in with
        var claimUser = {'name': socket.username, 'avatar': socket.avatar};
        var claimInstrument = knownInstrument(data && data.instrument) || knownInstrument({'name': Object.keys(instrumentsByName)[0]});

        // check if we already own a track
        if (socket.track != null) {
            socket.emit('err', {'msg': 'You can only control one track at a time!'});
            return;
        }

        // assign a track id
        var trackID = undefined;
        for(var i = 0; i < TRACK_COUNT; i++) {
            trackID = 'track' + i;
            if (tracks[trackID].user == null) {
                tracks[trackID].user = claimUser;
                tracks[trackID].instrument = claimInstrument;
                break;
            }
            trackID = undefined;
        }
        if (trackID != undefined) {
            socket.track = trackID;
            console.log('assigned ' + trackID);
            // broadcast claim call to everyone including claimer
            var claimTimestamp = +new Date();
            tracks[trackID].timestamp = claimTimestamp;
            var return_data = {
                'trackID': trackID,
                'user': claimUser,
                'timestamp': claimTimestamp,
                'instrument': claimInstrument
            };
            io.emit('claim', return_data);
        }
        // all tracks taken
        else {
            socket.emit('err', {'msg': 'Sorry all tracks are currently occupied by other users :('});
        }
    });

    //----------- RELEASE ------------
    socket.on('release', function() {
        tracks.releaseClaimed(socket);
    });

    //----------- INSTRUMENT ------------
    socket.on('instrument', function(data) {
        // TODO update server track owner data
        var instrument = knownInstrument(data && data.instrument);
        if (instrument && socket.track != null && socket.track === data.trackID) {
            console.log(data.trackID + ' instrument changed to ' + instrument.name);

            if (instrument.sounds.length != tracks[socket.track].instrument.sounds.length) {
                tracks[socket.track].clearSteps();
            }
            tracks[socket.track].instrument = instrument;
            socket.broadcast.emit('instrument', {'trackID': socket.track, 'instrument': instrument});
        }
    });

    //------------ CHAT --------------
    socket.on('chat', function(data) {
        if (socket.username != null && data && typeof data.content === 'string' && data.content.length) {
            socket.broadcast.emit('chat', {'username': socket.username, 'content': htmlEscape(data.content.slice(0, 500))});
        }
    });

    //----------- ADMIN --------------
    socket.on('admindc', function(data) {
        if (adminPassword && data && data.password === adminPassword) {
            for (var i=0; i < TRACK_COUNT; i++) {
                var trackID = 'track' + i;
                if (tracks[trackID] != undefined && tracks[trackID].user != null && tracks[trackID].user.name == data.username) {
                    // TODO, refactor this to ensure DRY
                    if (socket.username != data.username) {
                        tracks[trackID].user = null;
                        tracks[trackID].instrument = null;
                        tracks[trackID].clearSteps();
                        io.emit('release', {'trackID': trackID});
                        console.log('** ' + socket.username + ' KICKED ' + data.username);
                    }
                }
            }
        }
    });
});
