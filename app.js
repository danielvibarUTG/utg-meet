const els = {
  screenVideo: document.querySelector("#screenVideo"),
  emptyState: document.querySelector("#emptyState"),
  roomInput: document.querySelector("#roomInput"),
  signalText: document.querySelector("#signalText"),
  peerIdText: document.querySelector("#peerIdText"),
  participantCount: document.querySelector("#participantCount"),
  connectionState: document.querySelector("#connectionState"),
  shareBtn: document.querySelector("#shareBtn"),
  joinBtn: document.querySelector("#joinBtn"),
  randomBtn: document.querySelector("#randomBtn"),
  copyBtn: document.querySelector("#copyBtn"),
  leaveBtn: document.querySelector("#leaveBtn"),
  controlBar: document.querySelector("#controlBar"),
  hideControlsBtn: document.querySelector("#hideControlsBtn"),
  showControlsBtn: document.querySelector("#showControlsBtn"),
};

const state = {
  peer: null,
  call: null,
  conn: null,
  screenStream: null,
  placeholderStream: null,
  roomCode: "",
  role: "idle",
};

const peerOptions = {
  debug: 1,
  config: {
    iceServers: [
      { urls: "stun:stun.l.google.com:19302" },
      { urls: "stun:global.stun.twilio.com:3478" },
    ],
  },
};

function normalizeRoomCode(value) {
  return value
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, "")
    .slice(0, 32);
}

function randomRoomCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(5));
  return Array.from(bytes, (byte) => (byte % 36).toString(36).toUpperCase()).join("");
}

function setStatus(text, type = "idle") {
  els.signalText.textContent = text;
  document.querySelectorAll(".status-dot").forEach((dot) => {
    dot.classList.toggle("live", type === "live");
    dot.classList.toggle("error", type === "error");
  });
}

function setConnection(text, participants = null) {
  els.connectionState.textContent = text;
  if (participants) {
    els.participantCount.textContent = participants;
  }
}

function setRoom(code) {
  state.roomCode = normalizeRoomCode(code);
  els.roomInput.value = state.roomCode;
  const url = new URL(window.location.href);
  if (state.roomCode) {
    url.searchParams.set("room", state.roomCode);
  } else {
    url.searchParams.delete("room");
  }
  els.copyBtn.disabled = !state.roomCode;
  window.history.replaceState({}, "", url);
}

function setVideoStream(stream) {
  els.screenVideo.srcObject = stream;
  els.emptyState.classList.toggle("hidden", Boolean(stream));
}

async function ensureScreenStream() {
  if (state.screenStream) return state.screenStream;

  try {
    state.screenStream = await navigator.mediaDevices.getDisplayMedia({
      video: {
        displaySurface: "monitor",
        frameRate: { ideal: 30, max: 60 },
      },
      audio: true,
    });
    setVideoStream(state.screenStream);
    state.screenStream.getVideoTracks()[0]?.addEventListener("ended", () => {
      setStatus("Screen sharing stopped");
      setConnection("Stopped", state.role === "host" ? "1 / 2" : null);
      setVideoStream(null);
      state.screenStream = null;
    });
    return state.screenStream;
  } catch (error) {
    setStatus("Screen share cancelled", "error");
    throw error;
  }
}

function attachPeerEvents(peer, role) {
  peer.on("open", (id) => {
    els.peerIdText.textContent = id;
    setStatus("Connected to signaling server", "live");
    setConnection(role === "host" ? "Sharing" : "Connecting", "1 / 2");
    els.leaveBtn.disabled = false;
  });

  peer.on("connection", (conn) => {
    state.conn = conn;
    conn.on("open", () => conn.send({ type: "hello", role }));
  });

  peer.on("call", async (incomingCall) => {
    state.call = incomingCall;
    const stream = await ensureScreenStream();
    incomingCall.answer(stream);
    wireCall(incomingCall);
  });

  peer.on("disconnected", () => {
    setStatus("Signaling disconnected", "error");
    setConnection("Disconnected");
  });

  peer.on("error", (error) => {
    const conflict = error.type === "unavailable-id";
    setStatus(conflict ? "Room code already in use" : "PeerJS error", "error");
    setConnection(conflict ? "Choose another code" : error.type || "Error");
    console.error(error);
  });
}

function wireCall(call) {
  call.on("stream", (remoteStream) => {
    if (state.role === "viewer") {
      setVideoStream(remoteStream);
    }
    setStatus(state.role === "host" ? "Viewer connected" : "Viewing screen", "live");
    setConnection("Excellent", "2 / 2");
  });

  call.on("close", () => {
    if (state.role === "viewer") {
      setVideoStream(null);
    }
    setConnection("Peer left", state.role === "host" ? "1 / 2" : "0 / 2");
  });

  call.on("error", (error) => {
    setStatus("Share failed", "error");
    setConnection(error.type || "Call error");
    console.error(error);
  });
}

function getPlaceholderStream() {
  if (state.placeholderStream) return state.placeholderStream;

  const canvas = document.createElement("canvas");
  canvas.width = 2;
  canvas.height = 2;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#050708";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  state.placeholderStream = canvas.captureStream(1);
  return state.placeholderStream;
}

async function startSharing() {
  const code = normalizeRoomCode(els.roomInput.value || randomRoomCode());
  setRoom(code);
  await ensureScreenStream();
  destroyPeerOnly();
  state.role = "host";
  state.peer = new Peer(code, peerOptions);
  attachPeerEvents(state.peer, "host");
}

async function viewRoom() {
  const code = normalizeRoomCode(els.roomInput.value);
  if (!code) {
    setStatus("Enter a room code", "error");
    return;
  }

  setRoom(code);
  destroyPeerOnly();
  state.role = "viewer";
  state.peer = new Peer(peerOptions);
  attachPeerEvents(state.peer, "viewer");

  state.peer.on("open", () => {
    state.conn = state.peer.connect(code);
    state.call = state.peer.call(code, getPlaceholderStream());
    wireCall(state.call);
  });
}

function destroyPeerOnly() {
  if (state.call) state.call.close();
  if (state.conn) state.conn.close();
  if (state.peer) state.peer.destroy();
  state.call = null;
  state.conn = null;
  state.peer = null;
  if (state.role === "viewer") {
    setVideoStream(null);
  }
}

function leaveRoom() {
  destroyPeerOnly();
  if (state.screenStream) {
    state.screenStream.getTracks().forEach((track) => track.stop());
  }
  if (state.placeholderStream) {
    state.placeholderStream.getTracks().forEach((track) => track.stop());
  }
  state.screenStream = null;
  state.placeholderStream = null;
  state.role = "idle";
  setVideoStream(null);
  els.peerIdText.textContent = "none";
  els.participantCount.textContent = "0 / 2";
  els.leaveBtn.disabled = true;
  setStatus("Not connected");
  setConnection("Idle");
}

async function copyShareLink() {
  if (!state.roomCode) return;
  await navigator.clipboard.writeText(window.location.href);
  setStatus("Room link copied", "live");
}

function hideControls() {
  els.controlBar.classList.add("hidden");
  els.showControlsBtn.hidden = false;
}

function showControls() {
  els.controlBar.classList.remove("hidden");
  els.showControlsBtn.hidden = true;
}

function boot() {
  if (window.lucide) {
    window.lucide.createIcons();
  }

  const params = new URLSearchParams(window.location.search);
  setRoom(params.get("room") || randomRoomCode());

  els.roomInput.addEventListener("input", () => setRoom(els.roomInput.value));
  els.randomBtn.addEventListener("click", () => setRoom(randomRoomCode()));
  els.shareBtn.addEventListener("click", startSharing);
  els.joinBtn.addEventListener("click", viewRoom);
  els.copyBtn.addEventListener("click", copyShareLink);
  els.leaveBtn.addEventListener("click", leaveRoom);
  els.hideControlsBtn.addEventListener("click", hideControls);
  els.showControlsBtn.addEventListener("click", showControls);
}

window.addEventListener("beforeunload", leaveRoom);
boot();
