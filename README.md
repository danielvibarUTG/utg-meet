# UTG Meet

A GitHub Pages-hostable WebRTC screen-sharing room using PeerJS.

## How it works

- The static page can be hosted from GitHub Pages.
- PeerJS provides the signaling rendezvous using a room code.
- Everyone can share their screen with `getDisplayMedia()`.
- Everyone can enable microphone audio and mute themselves.
- Participants can choose whose screen is shown large while seeing thumbnail previews in the sidebar.
- Media uses a direct WebRTC mesh between browser peers when the network allows it.
- Public STUN servers are configured, but no TURN relay is included.

## Try it locally

Serve the folder and open the local URL:

```powershell
python -m http.server 8080
```

Then open `http://localhost:8080`, join a room in one browser, and use the same room code from another browser or device.

## GitHub Pages

Push these files to a repository and enable Pages for the branch. The app is static, so no build step is required.

## Limits

This is intentionally a small PeerJS prototype, not Jitsi:

- browser mesh rooms, so bandwidth and CPU grow as more people join
- no room presence list before joining
- no authentication
- no TURN server, so some restrictive networks may fail
- the public PeerJS signaling server is convenient for demos but not ideal for production
