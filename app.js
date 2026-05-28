const els = {
  mainVideo: document.querySelector("#mainVideo"),
  stageEmpty: document.querySelector("#stageEmpty"),
  roomInput: document.querySelector("#roomInput"),
  signalText: document.querySelector("#signalText"),
  peerIdText: document.querySelector("#peerIdText"),
  participantCount: document.querySelector("#participantCount"),
  sidebarCount: document.querySelector("#sidebarCount"),
  connectionState: document.querySelector("#connectionState"),
  joinBtn: document.querySelector("#joinBtn"),
  shareBtn: document.querySelector("#shareBtn"),
  micBtn: document.querySelector("#micBtn"),
  randomBtn: document.querySelector("#randomBtn"),
  copyBtn: document.querySelector("#copyBtn"),
  leaveBtn: document.querySelector("#leaveBtn"),
  controlBar: document.querySelector("#controlBar"),
  hideControlsBtn: document.querySelector("#hideControlsBtn"),
  showControlsBtn: document.querySelector("#showControlsBtn"),
  participantList: document.querySelector("#participantList"),
};

const state = {
  peer: null,
  roomCode: "",
  localId: "",
  isHost: false,
  selectedId: "",
  screenStream: null,
  micStream: null,
  micMuted: true,
  placeholderTrack: null,
  participants: new Map(),
  conns: new Map(),
  calls: new Map(),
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

function participantName(id) {
  if (!id) return "Guest";
  if (id === state.localId) return "You";
  return id === state.roomCode ? "Room Host" : `Guest ${id.slice(-4)}`;
}

function setStatus(text, type = "idle") {
  els.signalText.textContent = text;
  document.querySelectorAll(".status-dot").forEach((dot) => {
    dot.classList.toggle("live", type === "live");
    dot.classList.toggle("error", type === "error");
  });
}

function setConnection(text) {
  els.connectionState.textContent = text;
}

function setIconButton(button, icon, label) {
  button.innerHTML = `<i data-lucide="${icon}"></i><span>${label}</span>`;
  window.lucide?.createIcons();
}

function setEnteredRoom(entered) {
  els.joinBtn.hidden = entered;
  els.leaveBtn.hidden = !entered;
  els.joinBtn.disabled = entered;
  els.leaveBtn.disabled = !entered;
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

function getParticipant(id) {
  if (!state.participants.has(id)) {
    state.participants.set(id, {
      id,
      name: participantName(id),
      stream: null,
      sharing: false,
      micMuted: true,
      isLocal: id === state.localId,
    });
  }
  return state.participants.get(id);
}

function updateLocalParticipant() {
  if (!state.localId) return;
  const local = getParticipant(state.localId);
  local.name = "You";
  local.isLocal = true;
  local.stream = getPublishStream();
  local.sharing = Boolean(state.screenStream);
  local.micMuted = state.micMuted || !state.micStream;
}

function getPlaceholderTrack() {
  if (state.placeholderTrack && state.placeholderTrack.readyState === "live") {
    return state.placeholderTrack;
  }

  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 360;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#050708";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = "#13c6b4";
  ctx.lineWidth = 8;
  ctx.strokeRect(236, 122, 168, 96);
  ctx.fillStyle = "#13c6b4";
  ctx.fillRect(304, 218, 32, 44);
  ctx.fillRect(274, 264, 92, 8);
  state.placeholderTrack = canvas.captureStream(1).getVideoTracks()[0];
  return state.placeholderTrack;
}

function getPublishStream() {
  const stream = new MediaStream();
  const screenTrack = state.screenStream?.getVideoTracks()[0];
  stream.addTrack(screenTrack && screenTrack.readyState === "live" ? screenTrack : getPlaceholderTrack());

  const micTrack = state.micStream?.getAudioTracks()[0];
  if (micTrack && micTrack.readyState === "live") {
    micTrack.enabled = !state.micMuted;
    stream.addTrack(micTrack);
  }

  return stream;
}

function shouldInitiateCall(remoteId) {
  return state.localId && remoteId && state.localId < remoteId;
}

function send(conn, message) {
  if (conn?.open) {
    conn.send({ ...message, from: state.localId });
  }
}

function broadcast(message, exceptId = "") {
  state.conns.forEach((conn, peerId) => {
    if (peerId !== exceptId) send(conn, message);
  });
}

function broadcastPresence() {
  updateLocalParticipant();
  broadcast({
    type: "presence",
    sharing: Boolean(state.screenStream),
    micMuted: state.micMuted || !state.micStream,
    name: "You",
  });
  renderParticipants();
}

function currentPeerIds() {
  return Array.from(state.participants.keys()).filter((id) => id !== state.localId);
}

function attachDataConnection(conn) {
  const peerId = conn.peer;
  if (state.conns.has(peerId)) return;

  state.conns.set(peerId, conn);
  getParticipant(peerId);
  renderParticipants();

  conn.on("open", () => {
    send(conn, {
      type: "hello",
      room: state.roomCode,
      sharing: Boolean(state.screenStream),
      micMuted: state.micMuted || !state.micStream,
      name: participantName(state.localId),
    });

    if (state.isHost) {
      send(conn, {
        type: "roster",
        peers: Array.from(state.participants.keys()).filter((id) => id !== peerId),
      });
      broadcast({ type: "peer-joined", id: peerId }, peerId);
    }

    if (shouldInitiateCall(peerId)) {
      callPeer(peerId);
    }
  });

  conn.on("data", (message) => handleDataMessage(peerId, message));
  conn.on("close", () => removePeer(peerId));
  conn.on("error", () => removePeer(peerId));
}

function handleDataMessage(peerId, message) {
  const participant = getParticipant(peerId);

  if (message.type === "hello" || message.type === "presence") {
    participant.name = message.name && message.name !== "You" ? message.name : participantName(peerId);
    participant.sharing = Boolean(message.sharing);
    participant.micMuted = Boolean(message.micMuted);
    renderParticipants();
  }

  if (message.type === "roster") {
    message.peers
      .filter((id) => id && id !== state.localId)
      .forEach((id) => connectToPeer(id));
  }

  if (message.type === "peer-joined" && message.id && message.id !== state.localId) {
    connectToPeer(message.id);
  }

  if (message.type === "recall" && shouldInitiateCall(peerId)) {
    callPeer(peerId);
  }

  if (message.type === "peer-left" && message.id) {
    removePeer(message.id);
  }
}

function connectToPeer(peerId) {
  if (!state.peer || !peerId || peerId === state.localId || state.conns.has(peerId)) return;
  getParticipant(peerId);
  const conn = state.peer.connect(peerId, { reliable: true });
  attachDataConnection(conn);
}

function callPeer(peerId) {
  if (!state.peer || !peerId || peerId === state.localId) return;
  const existing = state.calls.get(peerId);
  if (existing) existing.close();

  const call = state.peer.call(peerId, getPublishStream(), {
    metadata: {
      sharing: Boolean(state.screenStream),
      micMuted: state.micMuted || !state.micStream,
    },
  });
  wireCall(call, peerId);
}

function wireCall(call, peerId) {
  state.calls.set(peerId, call);

  call.on("stream", (remoteStream) => {
    const participant = getParticipant(peerId);
    participant.stream = remoteStream;
    if (call.metadata) {
      participant.sharing = Boolean(call.metadata.sharing);
      participant.micMuted = Boolean(call.metadata.micMuted);
    }
    if (!state.selectedId || state.selectedId === peerId) {
      selectParticipant(peerId);
    }
    setStatus("Connected", "live");
    setConnection("Mesh active");
    renderParticipants();
  });

  call.on("close", () => {
    if (state.calls.get(peerId) === call) {
      state.calls.delete(peerId);
    }
  });

  call.on("error", (error) => {
    console.error(error);
    setStatus("Media call failed", "error");
  });
}

function republish() {
  if (!state.localId) return;
  updateLocalParticipant();
  renderParticipants();
  broadcastPresence();

  currentPeerIds().forEach((peerId) => {
    if (shouldInitiateCall(peerId)) {
      callPeer(peerId);
    } else {
      send(state.conns.get(peerId), { type: "recall" });
    }
  });
}

function removePeer(peerId) {
  const conn = state.conns.get(peerId);
  if (conn) conn.close();
  state.conns.delete(peerId);

  const call = state.calls.get(peerId);
  if (call) call.close();
  state.calls.delete(peerId);

  state.participants.delete(peerId);
  if (state.selectedId === peerId) {
    selectParticipant(state.localId || Array.from(state.participants.keys())[0] || "");
  }
  renderParticipants();
}

async function joinRoom() {
  const code = normalizeRoomCode(els.roomInput.value || randomRoomCode());
  setRoom(code);
  cleanupPeer();

  state.isHost = false;
  setStatus("Joining room...", "live");
  setConnection("Connecting");

  const peer = new Peer(peerOptions);
  state.peer = peer;
  attachPeerEvents(peer, "viewer");

  peer.on("open", () => {
    if (state.localId === state.roomCode) return;
    connectToPeer(state.roomCode);
  });
}

async function createHostRoom() {
  const code = normalizeRoomCode(els.roomInput.value || randomRoomCode());
  setRoom(code);
  cleanupPeer();

  state.isHost = true;
  setStatus("Opening room...", "live");
  setConnection("Hosting");

  const peer = new Peer(code, peerOptions);
  state.peer = peer;
  attachPeerEvents(peer, "host");
}

function attachPeerEvents(peer) {
  peer.on("open", (id) => {
    state.localId = id;
    state.isHost = id === state.roomCode;
    els.peerIdText.textContent = id;
    setIconButton(els.joinBtn, "log-in", "Enter Room");
    els.shareBtn.disabled = false;
    els.micBtn.disabled = false;
    setEnteredRoom(true);
    updateLocalParticipant();
    selectParticipant(id);
    setStatus(state.isHost ? "Room open" : "Joined room", "live");
    setConnection(state.isHost ? "Hosting" : "Connected");
    renderParticipants();
  });

  peer.on("connection", attachDataConnection);

  peer.on("call", (incomingCall) => {
    const peerId = incomingCall.peer;
    incomingCall.answer(getPublishStream());
    wireCall(incomingCall, peerId);
  });

  peer.on("error", (error) => {
    if (error.type === "unavailable-id" && !state.isHost) {
      setStatus("Room unavailable", "error");
      setConnection("No host");
      return;
    }

    if (error.type === "unavailable-id") {
      joinRoom();
      return;
    }

    console.error(error);
    setStatus("PeerJS error", "error");
    setConnection(error.type || "Error");
  });
}

async function startScreenShare() {
  if (!state.peer) {
    await createHostRoom();
  }

  try {
    state.screenStream = await navigator.mediaDevices.getDisplayMedia({
      video: {
        displaySurface: "monitor",
        frameRate: { ideal: 30, max: 60 },
      },
      audio: true,
    });

    state.screenStream.getVideoTracks()[0]?.addEventListener("ended", stopScreenShare);
    els.shareBtn.querySelector("span").textContent = "Stop Share";
    els.shareBtn.setAttribute("aria-pressed", "true");
    setStatus("Sharing screen", "live");
    republish();
  } catch (error) {
    setStatus("Screen share cancelled", "error");
  }
}

function stopScreenShare() {
  if (state.screenStream) {
    state.screenStream.getTracks().forEach((track) => track.stop());
  }
  state.screenStream = null;
  els.shareBtn.querySelector("span").textContent = "Share Screen";
  els.shareBtn.setAttribute("aria-pressed", "false");
  setStatus("Screen sharing stopped");
  republish();
}

async function toggleScreenShare() {
  if (state.screenStream) {
    stopScreenShare();
  } else {
    await startScreenShare();
  }
}

async function toggleMic() {
  if (!state.peer) {
    await createHostRoom();
  }

  if (!state.micStream) {
    try {
      state.micStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      state.micMuted = false;
    } catch (error) {
      setStatus("Microphone blocked", "error");
      return;
    }
  } else {
    state.micMuted = !state.micMuted;
  }

  const micTrack = state.micStream.getAudioTracks()[0];
  if (micTrack) micTrack.enabled = !state.micMuted;

  els.micBtn.setAttribute("aria-pressed", String(state.micMuted));
  setIconButton(els.micBtn, state.micMuted ? "mic-off" : "mic", state.micMuted ? "Unmute" : "Mute");
  republish();
}

function selectParticipant(id) {
  if (!id || !state.participants.has(id)) return;
  state.selectedId = id;
  const participant = state.participants.get(id);
  els.mainVideo.srcObject = participant.stream;
  els.mainVideo.muted = id === state.localId;
  els.stageEmpty.classList.toggle("hidden", Boolean(participant.stream && participant.sharing));
  renderParticipants();
}

function renderParticipants() {
  const participants = Array.from(state.participants.values());
  els.participantCount.textContent = String(participants.length);
  els.sidebarCount.textContent = `${participants.filter((p) => p.sharing).length} live`;

  participants.sort((a, b) => {
    if (a.id === state.localId) return -1;
    if (b.id === state.localId) return 1;
    return a.name.localeCompare(b.name);
  });

  els.participantList.innerHTML = "";
  participants.forEach((participant) => {
    const button = document.createElement("button");
    button.className = `participant-card${participant.id === state.selectedId ? " selected" : ""}`;
    button.type = "button";
    button.addEventListener("click", () => selectParticipant(participant.id));

    const thumbWrap = document.createElement("div");
    thumbWrap.className = "thumb-wrap";

    const video = document.createElement("video");
    video.autoplay = true;
    video.playsInline = true;
    video.muted = true;
    video.srcObject = participant.stream;

    const empty = document.createElement("div");
    empty.className = `thumb-empty${participant.stream && participant.sharing ? " hidden" : ""}`;
    empty.innerHTML = `<i data-lucide="monitor-off"></i><span>No screen</span>`;

    thumbWrap.append(video, empty);

    const info = document.createElement("div");
    info.className = "participant-info";
    info.innerHTML = `
      <span class="participant-name">${participant.name}</span>
      <span class="participant-badges">
        <i class="${participant.sharing ? "live" : ""}" data-lucide="monitor-up"></i>
        <i class="${participant.micMuted ? "muted" : "live"}" data-lucide="${participant.micMuted ? "mic-off" : "mic"}"></i>
      </span>
    `;

    button.append(thumbWrap, info);
    els.participantList.append(button);
  });

  window.lucide?.createIcons();
}

function cleanupPeer() {
  state.conns.forEach((conn) => conn.close());
  state.calls.forEach((call) => call.close());
  if (state.peer) state.peer.destroy();
  state.peer = null;
  state.conns.clear();
  state.calls.clear();
  state.participants.clear();
  state.localId = "";
  state.selectedId = "";
}

function leaveRoom() {
  broadcast({ type: "peer-left", id: state.localId });
  cleanupPeer();
  if (state.screenStream) state.screenStream.getTracks().forEach((track) => track.stop());
  if (state.micStream) state.micStream.getTracks().forEach((track) => track.stop());
  if (state.placeholderTrack) state.placeholderTrack.stop();
  state.screenStream = null;
  state.micStream = null;
  state.placeholderTrack = null;
  state.micMuted = true;
  state.isHost = false;
  els.mainVideo.srcObject = null;
  els.stageEmpty.classList.remove("hidden");
  els.peerIdText.textContent = "none";
  setIconButton(els.joinBtn, "log-in", "Enter Room");
  setEnteredRoom(false);
  els.shareBtn.disabled = true;
  els.shareBtn.querySelector("span").textContent = "Share Screen";
  els.shareBtn.setAttribute("aria-pressed", "false");
  els.micBtn.disabled = true;
  els.micBtn.setAttribute("aria-pressed", "false");
  els.micBtn.innerHTML = `<i data-lucide="mic"></i><span>Mic On</span>`;
  setStatus("Not connected");
  setConnection("Idle");
  renderParticipants();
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
  window.lucide?.createIcons();

  const params = new URLSearchParams(window.location.search);
  setRoom(params.get("room") || randomRoomCode());

  els.roomInput.addEventListener("input", () => setRoom(els.roomInput.value));
  els.randomBtn.addEventListener("click", () => setRoom(randomRoomCode()));
  els.joinBtn.addEventListener("click", () => {
    if (normalizeRoomCode(els.roomInput.value) === state.roomCode && !state.peer) {
      createHostRoom();
    } else {
      joinRoom();
    }
  });
  els.shareBtn.addEventListener("click", toggleScreenShare);
  els.micBtn.addEventListener("click", toggleMic);
  els.copyBtn.addEventListener("click", copyShareLink);
  els.leaveBtn.addEventListener("click", leaveRoom);
  els.hideControlsBtn.addEventListener("click", hideControls);
  els.showControlsBtn.addEventListener("click", showControls);
  setEnteredRoom(false);
}

window.addEventListener("beforeunload", leaveRoom);
boot();
