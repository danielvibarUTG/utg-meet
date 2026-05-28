# Peer Room

A GitHub Pages-hostable two-person WebRTC screen-sharing room using PeerJS.

## How it works

- The static page can be hosted from GitHub Pages.
- PeerJS provides the signaling rendezvous using a room code.
- The host shares their screen with `getDisplayMedia()`.
- The viewer receives that screen over WebRTC peer-to-peer when the network allows it.
- Public STUN servers are configured, but no TURN relay is included.

## Try it locally

Serve the folder and open the local URL:

```powershell
python -m http.server 8080
```

Then open `http://localhost:8080`, click **Start Sharing** in one browser, and use **View Room** with the same room code from another browser or device.

## GitHub Pages

Push these files to a repository and enable Pages for the branch. The app is static, so no build step is required.

## Limits

This is intentionally a small PeerJS prototype, not Jitsi:

- one screen sharer and one viewer
- no room presence list before joining
- no authentication
- no TURN server, so some restrictive networks may fail
- the public PeerJS signaling server is convenient for demos but not ideal for production
