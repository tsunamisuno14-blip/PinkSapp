import { useState, useRef, useEffect, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { motion, AnimatePresence } from "framer-motion";

// ── Types ────────────────────────────────────────────────────────────
type Tab = "chats" | "contacts" | "groups" | "settings" | "profile" | "stickers";
type CallState = "calling" | "incoming" | "in-call" | null;
type Presence = "online" | "busy" | "offline" | "not in the mood";

interface ChatMsg { id: string; fromId: string; fromName: string; text: string; timestamp: number; mediaUrl?: string; mediaType?: "image"; }
interface Contact { userId: string; name: string; addedAt: number; }
interface Group { id: string; name: string; members: string[]; createdAt: number; }
interface OnlineUser { userId: string; name: string; presence?: string; }
interface Profile { name: string; bio: string; picture: string | null; }
interface AppSettings { bgValue: string; ringtone: string | null; ringtoneName: string; }
interface StatusPost { id: string; fromId: string; fromName: string; mediaUrl: string; mediaType: "image"|"video"; caption: string; timestamp: number; }

// ── Constants ─────────────────────────────────────────────────────────
const BG_PRESETS = [
  { label: "Pink",     value: "linear-gradient(135deg,#fff0f6 0%,#fce7f3 100%)" },
  { label: "Rose",     value: "linear-gradient(135deg,#fff1f2 0%,#ffe4e6 100%)" },
  { label: "Lavender", value: "linear-gradient(135deg,#f5f3ff 0%,#ede9fe 100%)" },
  { label: "Mint",     value: "linear-gradient(135deg,#f0fdf4 0%,#dcfce7 100%)" },
  { label: "Sky",      value: "linear-gradient(135deg,#f0f9ff 0%,#e0f2fe 100%)" },
  { label: "Cream",    value: "linear-gradient(135deg,#fffbeb 0%,#fef3c7 100%)" },
  { label: "Dark",     value: "linear-gradient(135deg,#1e1b2e 0%,#2d1b4e 100%)" },
  { label: "Black",    value: "#0a0a0a" },
];
const ICE = [{ urls: "stun:stun.l.google.com:19302" }, { urls: "stun:stun1.l.google.com:19302" }];

// ── Helpers ───────────────────────────────────────────────────────────
function loadLS<T>(key: string, def: T): T {
  try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : def; } catch { return def; }
}
function safeSetLS(key: string, value: unknown): void {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
}

// IDB for large blobs (ringtone audio, custom background image)
function openIDB(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const req = indexedDB.open("pink-chat-store", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("blobs");
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  });
}
async function saveIDB(key: string, value: string | null): Promise<void> {
  try {
    const db = await openIDB();
    const tx = db.transaction("blobs", "readwrite");
    if (value === null) tx.objectStore("blobs").delete(key);
    else tx.objectStore("blobs").put(value, key);
  } catch {}
}
async function loadIDB(key: string): Promise<string | null> {
  try {
    const db = await openIDB();
    return new Promise((res) => {
      const req = db.transaction("blobs", "readonly").objectStore("blobs").get(key);
      req.onsuccess = () => res(req.result ?? null);
      req.onerror = () => res(null);
    });
  } catch { return null; }
}
async function compressImage(dataUrl: string): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const max = 900; const s = Math.min(1, max / img.width);
      const c = document.createElement("canvas");
      c.width = img.width * s; c.height = img.height * s;
      c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL("image/jpeg", 0.78));
    }; img.src = dataUrl;
  });
}
function showNotif(title: string, body: string) {
  if ("Notification" in window && Notification.permission === "granted" && document.hidden)
    new Notification(title, { body });
}

// ── App ───────────────────────────────────────────────────────────────
export default function App() {
  const [myId] = useState(() => loadLS("pink-myId", "user_" + Math.random().toString(36).slice(2, 8)));
  const [profile, setProfile] = useState<Profile>(() => loadLS("pink-profile", { name: "", bio: "", picture: null }));
  const [profileDraft, setProfileDraft] = useState<Profile>(profile);
  const [profileSaved, setProfileSaved] = useState(false);
  const [settings, setSettings] = useState<AppSettings>(() => {
    const s = loadLS("pink-settings2", { bgValue: BG_PRESETS[0].value, ringtone: null, ringtoneName: "" });
    // Migrate: if old data had ringtone/custom bg in localStorage, move them to IDB
    if (s.ringtone || (s.bgValue && s.bgValue.startsWith('url("data:'))) {
      setTimeout(() => {
        if (s.ringtone) saveIDB("pink-ringtone", s.ringtone);
        if (s.bgValue && s.bgValue.startsWith('url("data:')) saveIDB("pink-bg", s.bgValue);
        try { localStorage.removeItem("pink-settings2"); } catch {}
      }, 0);
    }
    // bgValue placeholder for custom bg — actual value loaded from IDB in useEffect
    if (s.bgValue === "__custom__" || (s.bgValue && s.bgValue.startsWith('url("data:'))) s.bgValue = BG_PRESETS[0].value;
    return { ...s, ringtone: null };
  });
  const [contacts, setContacts] = useState<Contact[]>(() => loadLS("pink-contacts2", []));
  const [groups, setGroups] = useState<Group[]>(() => loadLS("pink-groups2", []));
  const [dmMessages, setDmMessages] = useState<Record<string, ChatMsg[]>>(() => loadLS("pink-dms", {}));
  const [groupMessages, setGroupMessages] = useState<Record<string, ChatMsg[]>>(() => loadLS("pink-grpmsgs", {}));
  const [globalMessages, setGlobalMessages] = useState<ChatMsg[]>([]);
  const [statusPosts, setStatusPosts] = useState<StatusPost[]>([]);
  const [onlineUsers, setOnlineUsers] = useState<OnlineUser[]>([]);
  const [wsReady, setWsReady] = useState(false);
  const [activeTab, setActiveTab] = useState<Tab>("chats");
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [unread, setUnread] = useState<Record<string, number>>({});
  const [newContactCode, setNewContactCode] = useState("");
  const [contactError, setContactError] = useState("");
  const [showCreateGroup, setShowCreateGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState("");
  const [newGroupMembers, setNewGroupMembers] = useState<Set<string>>(new Set());
  const [managingGroupId, setManagingGroupId] = useState<string | null>(null);
  const [statusDraft, setStatusDraft] = useState<{ url: string; type: "image"|"video" } | null>(null);
  const [statusCaption, setStatusCaption] = useState("");
  const [callState, setCallState] = useState<CallState>(null);
  const [callPeerId, setCallPeerId] = useState<string | null>(null);
  const [callPeerName, setCallPeerName] = useState("");
  const [callDuration, setCallDuration] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [userPresence, setUserPresence] = useState<Presence>(() => loadLS("pink-presence", "online") as Presence);
  const [viewingStatus, setViewingStatus] = useState<StatusPost | null>(null);
  const [stickers, setStickers] = useState<string[]>([]);
  const [stickerTool, setStickerTool] = useState<"draw" | "eraser" | "text">("draw");
  const [stickerColor, setStickerColor] = useState("#ec4899");
  const [stickerSize, setStickerSize] = useState(6);
  const [stickerBg, setStickerBg] = useState("#ffffff");
  const [stickerText, setStickerText] = useState("");
  const stickerCanvasRef = useRef<HTMLCanvasElement>(null);
  const isStickerDrawing = useRef(false);
  const lastStickerPos = useRef<{ x: number; y: number } | null>(null);
  const stickerCanvasReady = useRef(false);

  const wsRef = useRef<WebSocket | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const ringtoneRef = useRef<HTMLAudioElement | null>(null);
  const ringIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const callTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const profilePicRef = useRef<HTMLInputElement>(null);
  const statusFileRef = useRef<HTMLInputElement>(null);
  const ringtoneFileRef = useRef<HTMLInputElement>(null);
  const bgImageRef = useRef<HTMLInputElement>(null);
  const chatImageRef = useRef<HTMLInputElement>(null);

  const myName = profile.name || myId;

  // ── Persist ─────────────────────────────────────────────────────────
  useEffect(() => { safeSetLS("pink-myId", myId); }, [myId]);
  useEffect(() => { safeSetLS("pink-profile", profile); }, [profile]);
  useEffect(() => {
    // Large blobs (ringtone audio, custom bg image) go to IDB; only small metadata in localStorage
    saveIDB("pink-ringtone", settings.ringtone);
    const isCustomBg = settings.bgValue.startsWith('url("data:');
    if (isCustomBg) saveIDB("pink-bg", settings.bgValue); else saveIDB("pink-bg", null);
    safeSetLS("pink-settings2", { ...settings, ringtone: null, bgValue: isCustomBg ? "__custom__" : settings.bgValue });
  }, [settings]);
  useEffect(() => { safeSetLS("pink-contacts2", contacts); }, [contacts]);
  useEffect(() => { safeSetLS("pink-groups2", groups); }, [groups]);
  useEffect(() => { safeSetLS("pink-dms", dmMessages); }, [dmMessages]);
  useEffect(() => { safeSetLS("pink-grpmsgs", groupMessages); }, [groupMessages]);
  useEffect(() => {
    safeSetLS("pink-presence", userPresence);
    if (wsRef.current?.readyState === WebSocket.OPEN)
      wsRef.current.send(JSON.stringify({ type: "set-presence", presence: userPresence }));
  }, [userPresence]);
  // Hydrate large blobs from IDB on mount
  useEffect(() => {
    loadIDB("pink-ringtone").then(data => { if (data) setSettings(s => ({ ...s, ringtone: data })); });
    loadIDB("pink-bg").then(data => { if (data) setSettings(s => ({ ...s, bgValue: data })); });
    loadIDB("pink-stickers").then(data => { if (data) { try { setStickers(JSON.parse(data)); } catch {} } });
  }, []);

  // Init sticker canvas when tab opens
  useEffect(() => {
    if (activeTab !== "stickers") return;
    if (stickerCanvasReady.current) return;
    stickerCanvasReady.current = true;
    const init = () => {
      const canvas = stickerCanvasRef.current; if (!canvas) return;
      const ctx = canvas.getContext("2d"); if (!ctx) return;
      ctx.fillStyle = stickerBg;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    };
    setTimeout(init, 50);
  }, [activeTab]);
  useEffect(() => { messagesEndRef.current?.scrollIntoView({ behavior: "smooth" }); }, [activeConvId, dmMessages, groupMessages, globalMessages]);
  useEffect(() => { if (activeTab === "profile") { setProfileDraft(profile); setProfileSaved(false); } }, [activeTab]);

  // Call timer
  useEffect(() => {
    if (callState === "in-call") { callTimerRef.current = setInterval(() => setCallDuration(d => d + 1), 1000); }
    else { clearInterval(callTimerRef.current!); setCallDuration(0); }
    return () => clearInterval(callTimerRef.current!);
  }, [callState]);

  // ── WebSocket ────────────────────────────────────────────────────────
  useEffect(() => {
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${proto}//${window.location.host}/api/ws`);
    wsRef.current = ws;

    ws.onopen = () => {
      ws.send(JSON.stringify({ type: "register", userId: myId, name: myName }));
      // Restore saved presence after connect
      const savedPresence = loadLS("pink-presence", "online");
      if (savedPresence !== "online") ws.send(JSON.stringify({ type: "set-presence", presence: savedPresence }));
      setWsReady(true);
      if ("Notification" in window && Notification.permission === "default") Notification.requestPermission();
    };

    ws.onmessage = (ev) => {
      let msg: Record<string, unknown>; try { msg = JSON.parse(ev.data); } catch { return; }
      const t = msg.type as string;

      if (t === "welcome") {
        setGlobalMessages((msg.globalChat as ChatMsg[]) || []);
        setStatusPosts((msg.statusHistory as StatusPost[]) || []);
        setOnlineUsers((msg.onlineUsers as OnlineUser[]) || []);
        return;
      }
      if (t === "online-users") { setOnlineUsers((msg.onlineUsers as OnlineUser[]) || []); return; }

      if (t === "chat") {
        const m = msg as unknown as ChatMsg;
        setGlobalMessages(p => [...p, m]);
        if (m.fromId !== myId) { bumpUnread("global"); showNotif(m.fromName, m.text); }
        return;
      }

      if (t === "dm") {
        const from = msg.from as string; const fromName = msg.fromName as string;
        const m: ChatMsg = { id: msg.id as string, fromId: from, fromName, text: msg.text as string, timestamp: msg.timestamp as number,
          ...(msg.mediaUrl ? { mediaUrl: msg.mediaUrl as string, mediaType: "image" as const } : {}) };
        setDmMessages(p => {
          const prev = p[from] || []; const next = [...prev, m];
          return { ...p, [from]: next.slice(-200) };
        });
        // Auto-add to contacts if unknown
        setContacts(prev => {
          if (prev.some(c => c.userId === from)) return prev;
          return [...prev, { userId: from, name: fromName, addedAt: Date.now() }];
        });
        if (activeConvId !== `dm_${from}` || activeTab !== "chats") { bumpUnread(`dm_${from}`); }
        showNotif(fromName, msg.text as string);
        return;
      }

      if (t === "group-message") {
        const gid = msg.groupId as string; const fromName = msg.fromName as string;
        const m: ChatMsg = { id: msg.id as string, fromId: msg.from as string, fromName, text: msg.text as string, timestamp: msg.timestamp as number,
          ...(msg.mediaUrl ? { mediaUrl: msg.mediaUrl as string, mediaType: "image" as const } : {}) };
        setGroupMessages(p => {
          const prev = p[gid] || []; const next = [...prev, m];
          return { ...p, [gid]: next.slice(-200) };
        });
        // Auto-add group if unknown
        setGroups(prev => {
          if (prev.some(g => g.id === gid)) return prev;
          return [...prev, { id: gid, name: msg.groupName as string || gid, members: [], createdAt: Date.now() }];
        });
        if (activeConvId !== `group_${gid}` || activeTab !== "chats") { bumpUnread(`group_${gid}`); }
        showNotif(`${msg.groupName || "Group"}: ${fromName}`, msg.text as string);
        return;
      }

      if (t === "delete-message") {
        const convKey = msg.convKey as string;
        const msgId = msg.msgId as string;
        if (convKey === "global") {
          setGlobalMessages(p => p.filter(m => m.id !== msgId));
        } else if (convKey.startsWith("dm_")) {
          const uid = convKey.slice(3);
          setDmMessages(p => ({ ...p, [uid]: (p[uid] || []).filter(m => m.id !== msgId) }));
        } else if (convKey.startsWith("group_")) {
          const gid = convKey.slice(6);
          setGroupMessages(p => ({ ...p, [gid]: (p[gid] || []).filter(m => m.id !== msgId) }));
        }
        return;
      }

      if (t === "call-announce") {
        if (msg.fromId === myId) return;
        setCallPeerId(msg.fromId as string); setCallPeerName(msg.fromName as string);
        setCallState("incoming"); startRingtone();
        showNotif("📞 Incoming Call", `${msg.fromName} is calling...`);
        return;
      }

      if (t === "call-accepted") {
        // I'm the caller, B accepted — stop outgoing ringtone, now create offer
        stopRingtone();
        const peerId = msg.fromId as string;
        setCallPeerId(peerId); setCallPeerName(msg.fromName as string);
        startCallerWebRTC(peerId);
        return;
      }

      if (t === "call-end") { if ((msg.fromId as string) !== myId) cleanupCall(false); return; }

      if (t === "signal") {
        const sig = msg.signal as Record<string, unknown>;
        const from = msg.from as string;
        if (sig.type === "offer") handleOffer(from, sig as RTCSessionDescriptionInit);
        else if (sig.type === "answer" && pcRef.current) {
          pcRef.current.setRemoteDescription(new RTCSessionDescription(sig as RTCSessionDescriptionInit));
          setCallState("in-call");
        } else if (sig.type === "ice" && pcRef.current) {
          pcRef.current.addIceCandidate(new RTCIceCandidate(sig.candidate as RTCIceCandidateInit)).catch(() => {});
        }
        return;
      }

      if (t === "status") {
        const s = msg as unknown as StatusPost;
        setStatusPosts(p => { if (p.some(x => x.id === s.id)) return p; return [s, ...p]; });
        if (s.fromId !== myId) showNotif(`📸 ${s.fromName}`, s.caption || "New status");
        return;
      }
    };

    ws.onerror = () => setWsReady(false);
    ws.onclose = () => setWsReady(false);
    return () => ws.close();
  }, [myId]);

  useEffect(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN)
      wsRef.current.send(JSON.stringify({ type: "update-name", name: myName }));
  }, [myName]);

  const bumpUnread = (convId: string) => setUnread(p => ({ ...p, [convId]: (p[convId] || 0) + 1 }));
  const clearUnread = (convId: string) => setUnread(p => { const n = { ...p }; delete n[convId]; return n; });

  // ── Ringtone ─────────────────────────────────────────────────────────
  const startRingtone = () => {
    if (settings.ringtone) {
      const a = new Audio(settings.ringtone); a.loop = true; a.play().catch(() => {});
      ringtoneRef.current = a;
    } else {
      const play = () => { try { const ctx = new AudioContext(); const o = ctx.createOscillator(); const g = ctx.createGain(); o.connect(g); g.connect(ctx.destination); o.frequency.value = 480; g.gain.setValueAtTime(0.3, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45); o.start(); o.stop(ctx.currentTime + 0.45); } catch {} };
      play(); ringIntervalRef.current = setInterval(play, 1600);
    }
  };
  const stopRingtone = () => { ringtoneRef.current?.pause(); ringtoneRef.current = null; clearInterval(ringIntervalRef.current!); ringIntervalRef.current = null; };

  // ── WebRTC ───────────────────────────────────────────────────────────
  const sendSignal = useCallback((toId: string, signal: unknown) => {
    wsRef.current?.send(JSON.stringify({ type: "signal", to: toId, signal }));
  }, []);

  const makePc = useCallback((peerId: string) => {
    const pc = new RTCPeerConnection({ iceServers: ICE });
    pcRef.current = pc;
    pc.onicecandidate = e => { if (e.candidate) sendSignal(peerId, { type: "ice", candidate: e.candidate }); };
    pc.ontrack = e => {
      let a = remoteAudioRef.current;
      if (!a) { a = new Audio(); remoteAudioRef.current = a; }
      a.autoplay = true; a.srcObject = e.streams[0];
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "connected") setCallState("in-call");
      if (pc.connectionState === "disconnected" || pc.connectionState === "failed") cleanupCall(false);
    };
    return pc;
  }, [sendSignal]);

  // Called when I'm the CALLER and the callee accepted
  const startCallerWebRTC = async (peerId: string) => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      localStreamRef.current = stream;
      const pc = makePc(peerId);
      stream.getTracks().forEach(t => pc.addTrack(t, stream));
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      sendSignal(peerId, { type: "offer", sdp: offer.sdp });
    } catch { cleanupCall(false); }
  };

  // Called when I'm the CALLEE and receive an offer
  const handleOffer = async (peerId: string, offer: RTCSessionDescriptionInit) => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      localStreamRef.current = stream;
      const pc = makePc(peerId);
      stream.getTracks().forEach(t => pc.addTrack(t, stream));
      await pc.setRemoteDescription(new RTCSessionDescription(offer));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      sendSignal(peerId, { type: "answer", sdp: answer.sdp });
      setCallState("in-call");
    } catch { cleanupCall(false); }
  };

  const callContact = (contactId: string, contactName: string) => {
    setCallPeerId(contactId); setCallPeerName(contactName);
    setCallState("calling");
    startRingtone();
    wsRef.current?.send(JSON.stringify({ type: "call-contact", to: contactId }));
  };

  const answerCall = () => {
    stopRingtone();
    if (!callPeerId) return;
    setCallState("in-call"); // UI update; WebRTC starts after we send call-accepted
    wsRef.current?.send(JSON.stringify({ type: "call-accepted", to: callPeerId }));
    // WebRTC will start when we receive the offer from caller
  };

  const cleanupCall = (broadcast = true) => {
    stopRingtone();
    if (broadcast && callPeerId) wsRef.current?.send(JSON.stringify({ type: "call-end", to: callPeerId }));
    localStreamRef.current?.getTracks().forEach(t => t.stop());
    localStreamRef.current = null;
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;
    pcRef.current?.close(); pcRef.current = null;
    setCallState(null); setCallPeerId(null); setCallPeerName(""); setIsMuted(false);
  };

  const toggleMute = () => {
    localStreamRef.current?.getAudioTracks().forEach(t => { t.enabled = isMuted; });
    setIsMuted(m => !m);
  };

  // ── Messaging ────────────────────────────────────────────────────────
  const sendMessage = () => {
    if (!input.trim() || !activeConvId) return;
    const id = Date.now().toString();
    if (activeConvId === "global") {
      const m: ChatMsg = { id, fromId: myId, fromName: myName, text: input, timestamp: Date.now() };
      wsRef.current?.send(JSON.stringify({ type: "chat", ...m }));
    } else if (activeConvId.startsWith("dm_")) {
      const toId = activeConvId.slice(3);
      const m: ChatMsg = { id, fromId: myId, fromName: myName, text: input, timestamp: Date.now() };
      setDmMessages(p => { const prev = p[toId] || []; return { ...p, [toId]: [...prev, m].slice(-200) }; });
      wsRef.current?.send(JSON.stringify({ type: "dm", to: toId, ...m }));
    } else if (activeConvId.startsWith("group_")) {
      const gid = activeConvId.slice(6);
      const grp = groups.find(g => g.id === gid);
      const m: ChatMsg = { id, fromId: myId, fromName: myName, text: input, timestamp: Date.now() };
      setGroupMessages(p => { const prev = p[gid] || []; return { ...p, [gid]: [...prev, m].slice(-200) }; });
      if (grp) wsRef.current?.send(JSON.stringify({ type: "group-message", groupId: gid, groupName: grp.name, memberIds: grp.members, ...m }));
    }
    setInput("");
  };

  // ── Sticker Maker ─────────────────────────────────────────────────────
  const getStickerPos = (e: React.MouseEvent | React.TouchEvent, canvas: HTMLCanvasElement) => {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const src = "touches" in e ? e.touches[0] : e;
    return { x: (src.clientX - rect.left) * scaleX, y: (src.clientY - rect.top) * scaleY };
  };

  const startStickerDraw = (e: React.MouseEvent | React.TouchEvent) => {
    e.preventDefault();
    const canvas = stickerCanvasRef.current; if (!canvas) return;
    const ctx = canvas.getContext("2d"); if (!ctx) return;
    const pos = getStickerPos(e, canvas);
    if (stickerTool === "text" && stickerText.trim()) {
      ctx.font = `bold ${stickerSize * 5}px sans-serif`;
      ctx.fillStyle = stickerColor;
      ctx.fillText(stickerText.trim(), pos.x, pos.y);
      return;
    }
    isStickerDrawing.current = true;
    lastStickerPos.current = pos;
    ctx.beginPath();
    const r = (stickerTool === "eraser" ? stickerSize * 2.5 : stickerSize) / 2;
    ctx.arc(pos.x, pos.y, r, 0, Math.PI * 2);
    ctx.fillStyle = stickerTool === "eraser" ? stickerBg : stickerColor;
    ctx.fill();
  };

  const moveStickerDraw = (e: React.MouseEvent | React.TouchEvent) => {
    e.preventDefault();
    if (!isStickerDrawing.current) return;
    const canvas = stickerCanvasRef.current; if (!canvas) return;
    const ctx = canvas.getContext("2d"); if (!ctx) return;
    const pos = getStickerPos(e, canvas);
    const last = lastStickerPos.current; if (!last) return;
    ctx.beginPath();
    ctx.moveTo(last.x, last.y);
    ctx.lineTo(pos.x, pos.y);
    ctx.strokeStyle = stickerTool === "eraser" ? stickerBg : stickerColor;
    ctx.lineWidth = stickerTool === "eraser" ? stickerSize * 2.5 : stickerSize;
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.stroke();
    lastStickerPos.current = pos;
  };

  const endStickerDraw = () => { isStickerDrawing.current = false; lastStickerPos.current = null; };

  const clearStickerCanvas = () => {
    const canvas = stickerCanvasRef.current; if (!canvas) return;
    const ctx = canvas.getContext("2d"); if (!ctx) return;
    ctx.fillStyle = stickerBg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  };

  const saveNewSticker = () => {
    const canvas = stickerCanvasRef.current; if (!canvas) return;
    const dataUrl = canvas.toDataURL("image/png");
    const newList = [...stickers, dataUrl].slice(-30);
    setStickers(newList);
    saveIDB("pink-stickers", JSON.stringify(newList));
    clearStickerCanvas();
  };

  const deleteSticker = (idx: number) => {
    const newList = stickers.filter((_, i) => i !== idx);
    setStickers(newList);
    saveIDB("pink-stickers", JSON.stringify(newList));
  };

  const sendSticker = (dataUrl: string) => {
    if (!activeConvId) return;
    const id = Date.now().toString();
    const m: ChatMsg = { id, fromId: myId, fromName: myName, text: "", timestamp: Date.now(), mediaUrl: dataUrl, mediaType: "image" };
    if (activeConvId === "global") {
      wsRef.current?.send(JSON.stringify({ type: "chat", ...m }));
      setGlobalMessages(p => [...p, m]);
    } else if (activeConvId.startsWith("dm_")) {
      const toId = activeConvId.slice(3);
      setDmMessages(p => { const prev = p[toId] || []; return { ...p, [toId]: [...prev, m].slice(-200) }; });
      wsRef.current?.send(JSON.stringify({ type: "dm", to: toId, ...m }));
    } else if (activeConvId.startsWith("group_")) {
      const gid = activeConvId.slice(6);
      const grp = groups.find(g => g.id === gid);
      setGroupMessages(p => { const prev = p[gid] || []; return { ...p, [gid]: [...prev, m].slice(-200) }; });
      if (grp) wsRef.current?.send(JSON.stringify({ type: "group-message", groupId: gid, groupName: grp.name, memberIds: grp.members, ...m }));
    }
    setActiveTab("chats");
  };

  const deleteMessage = (msgId: string) => {
    if (!activeConvId) return;
    const convKey = activeConvId;
    if (convKey === "global") {
      setGlobalMessages(p => p.filter(m => m.id !== msgId));
    } else if (convKey.startsWith("dm_")) {
      const uid = convKey.slice(3);
      setDmMessages(p => ({ ...p, [uid]: (p[uid] || []).filter(m => m.id !== msgId) }));
      wsRef.current?.send(JSON.stringify({ type: "delete-message", to: uid, msgId, convKey }));
    } else if (convKey.startsWith("group_")) {
      const gid = convKey.slice(6);
      const grp = groups.find(g => g.id === gid);
      setGroupMessages(p => ({ ...p, [gid]: (p[gid] || []).filter(m => m.id !== msgId) }));
      grp?.members.forEach(mid => {
        if (mid !== myId) wsRef.current?.send(JSON.stringify({ type: "delete-message", to: mid, msgId, convKey }));
      });
    }
  };

  const sendImage = async (file: File) => {
    if (!activeConvId) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      const raw = ev.target?.result as string;
      const compressed = await compressImage(raw);
      const id = Date.now().toString();
      const m: ChatMsg = { id, fromId: myId, fromName: myName, text: "", timestamp: Date.now(), mediaUrl: compressed, mediaType: "image" };
      if (activeConvId === "global") {
        wsRef.current?.send(JSON.stringify({ type: "chat", ...m }));
        setGlobalMessages(p => [...p, m]);
      } else if (activeConvId.startsWith("dm_")) {
        const toId = activeConvId.slice(3);
        setDmMessages(p => { const prev = p[toId] || []; return { ...p, [toId]: [...prev, m].slice(-200) }; });
        wsRef.current?.send(JSON.stringify({ type: "dm", to: toId, ...m }));
      } else if (activeConvId.startsWith("group_")) {
        const gid = activeConvId.slice(6);
        const grp = groups.find(g => g.id === gid);
        setGroupMessages(p => { const prev = p[gid] || []; return { ...p, [gid]: [...prev, m].slice(-200) }; });
        if (grp) wsRef.current?.send(JSON.stringify({ type: "group-message", groupId: gid, groupName: grp.name, memberIds: grp.members, ...m }));
      }
    };
    reader.readAsDataURL(file);
  };

  // ── Contacts ─────────────────────────────────────────────────────────
  const addContact = () => {
    const code = newContactCode.trim();
    if (!code) { setContactError("Enter a friend code."); return; }
    if (code === myId) { setContactError("That's your own code!"); return; }
    if (contacts.some(c => c.userId === code)) { setContactError("Already in contacts."); return; }
    setContacts(p => [...p, { userId: code, name: code, addedAt: Date.now() }]);
    setNewContactCode(""); setContactError("");
  };

  const openDM = (contactId: string) => {
    setActiveConvId(`dm_${contactId}`);
    setActiveTab("chats");
    clearUnread(`dm_${contactId}`);
  };

  // ── Groups ───────────────────────────────────────────────────────────
  const createGroup = () => {
    if (!newGroupName.trim()) return;
    const id = "grp_" + Date.now().toString(36);
    const memberSet = Array.from(newGroupMembers);
    const members = [...memberSet, myId];
    setGroups(p => [...p, { id, name: newGroupName.trim(), members, createdAt: Date.now() }]);
    // Auto-add members to contacts if not already there
    setContacts(prev => {
      let updated = prev;
      memberSet.forEach(uid => {
        if (!updated.some(c => c.userId === uid)) {
          const onlineUser = onlineUsers.find(u => u.userId === uid);
          updated = [...updated, { userId: uid, name: onlineUser?.name || uid, addedAt: Date.now() }];
        }
      });
      return updated;
    });
    setNewGroupName(""); setNewGroupMembers(new Set()); setShowCreateGroup(false);
  };

  const addMemberToGroup = (groupId: string, userId: string) => {
    setGroups(p => p.map(g => g.id === groupId && !g.members.includes(userId) ? { ...g, members: [...g.members, userId] } : g));
    // Auto-add to contacts if not already there
    setContacts(prev => {
      if (prev.some(c => c.userId === userId)) return prev;
      const onlineUser = onlineUsers.find(u => u.userId === userId);
      return [...prev, { userId, name: onlineUser?.name || userId, addedAt: Date.now() }];
    });
  };

  const removeMemberFromGroup = (groupId: string, userId: string) => {
    setGroups(p => p.map(g => g.id === groupId ? { ...g, members: g.members.filter(m => m !== userId) } : g));
  };

  const openGroup = (groupId: string) => {
    setActiveConvId(`group_${groupId}`);
    setActiveTab("chats");
    clearUnread(`group_${groupId}`);
  };

  // ── Status ───────────────────────────────────────────────────────────
  const postStatus = async () => {
    if (!statusDraft) return;
    let mediaUrl = statusDraft.url;
    if (statusDraft.type === "image") mediaUrl = await compressImage(mediaUrl);
    const post: StatusPost = { id: Date.now().toString(), fromId: myId, fromName: myName, mediaUrl, mediaType: statusDraft.type, caption: statusCaption, timestamp: Date.now() };
    wsRef.current?.send(JSON.stringify({ type: "status", ...post }));
    setStatusDraft(null); setStatusCaption("");
  };

  // ── Derived ───────────────────────────────────────────────────────────
  const isDark = settings.bgValue === "#0a0a0a" || settings.bgValue.includes("1e1b2e");
  const tx = isDark ? "text-gray-100" : "text-gray-800";
  const txm = isDark ? "text-gray-400" : "text-gray-500";
  const card = isDark ? "bg-gray-800 border-gray-700" : "bg-white border-pink-100";
  const inpCls = `rounded-full text-sm ${isDark ? "bg-gray-700 border-gray-600 text-gray-100 placeholder:text-gray-400" : "bg-pink-50 border-pink-200"}`;
  const fmt = (s: number) => `${String(Math.floor(s/60)).padStart(2,"0")}:${String(s%60).padStart(2,"0")}`;

  const convMessages = (): ChatMsg[] => {
    if (!activeConvId) return [];
    if (activeConvId === "global") return globalMessages;
    if (activeConvId.startsWith("dm_")) return dmMessages[activeConvId.slice(3)] || [];
    if (activeConvId.startsWith("group_")) return groupMessages[activeConvId.slice(6)] || [];
    return [];
  };

  const convTitle = (): string => {
    if (!activeConvId) return "";
    if (activeConvId === "global") return "🌐 Global Chat";
    if (activeConvId.startsWith("dm_")) {
      const uid = activeConvId.slice(3);
      return contacts.find(c => c.userId === uid)?.name || uid;
    }
    if (activeConvId.startsWith("group_")) return groups.find(g => g.id === activeConvId.slice(6))?.name || "Group";
    return "";
  };

  const isOnline = (uid: string) => onlineUsers.some(u => u.userId === uid && u.presence !== "offline");

  const tabs: { id: Tab; icon: string; label: string }[] = [
    { id: "chats",    icon: "💬", label: "Chats" },
    { id: "contacts", icon: "👤", label: "Contacts" },
    { id: "groups",   icon: "👥", label: "Groups" },
    { id: "settings", icon: "⚙️", label: "Settings" },
    { id: "profile",  icon: "🌸", label: "Profile" },
  ];

  // ── Shared message list renderer ──────────────────────────────────────
  const renderMessages = (msgs: ChatMsg[]) => (
    <div className="flex-1 overflow-y-auto p-3 space-y-2 min-h-0">
      {msgs.length === 0 && (
        <div className={`text-center py-12 ${txm}`}><p className="text-4xl mb-2">💬</p><p className="text-sm">No messages yet.</p></div>
      )}
      {msgs.map(msg => {
        const isMe = msg.fromId === myId;
        return (
          <motion.div key={msg.id} initial={{ opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }}
            className={`flex items-end gap-2 group ${isMe ? "justify-end" : "justify-start"}`}>
            {!isMe && (
              <div className="w-7 h-7 rounded-full bg-pink-200 flex items-center justify-center text-xs font-bold text-pink-600 shrink-0">
                {msg.fromName[0]?.toUpperCase()}
              </div>
            )}
            <div className={`max-w-[72%] ${isMe ? "items-end" : "items-start"} flex flex-col`}>
              {!isMe && <p className="text-xs text-pink-400 mb-0.5 ml-1 font-medium">{msg.fromName}</p>}
              <div className={`rounded-2xl text-sm shadow-sm overflow-hidden ${isMe
                ? "bg-gradient-to-br from-pink-500 to-rose-500 text-white rounded-br-sm"
                : isDark ? "bg-gray-700 text-gray-100 rounded-bl-sm" : "bg-white border border-pink-100 text-gray-800 rounded-bl-sm"}`}>
                {msg.mediaUrl && (
                  <img src={msg.mediaUrl} alt="image" className="max-w-full rounded-xl cursor-pointer" style={{ maxHeight: 240 }}
                    onClick={() => window.open(msg.mediaUrl, "_blank")} />
                )}
                {msg.text && <p className="px-3.5 py-2">{msg.text}</p>}
              </div>
              <div className="flex items-center gap-1 mt-0.5 mx-1">
                <p className={`text-xs ${txm}`}>{new Date(msg.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</p>
                {isMe && (
                  <button onClick={() => deleteMessage(msg.id)}
                    className="opacity-0 group-hover:opacity-100 transition-opacity text-xs text-rose-400 hover:text-rose-600 ml-1">🗑</button>
                )}
              </div>
            </div>
            {isMe && profile.picture ? (
              <img src={profile.picture} className="w-6 h-6 rounded-full object-cover shrink-0 border border-pink-300" alt="" />
            ) : isMe ? (
              <div className="w-6 h-6 rounded-full bg-pink-400 flex items-center justify-center text-xs text-white shrink-0 font-bold">{myName[0]?.toUpperCase()}</div>
            ) : null}
          </motion.div>
        );
      })}
      <div ref={messagesEndRef} />
    </div>
  );

  // Build conversation list
  const allConvs = [
    { id: "global", name: "Global Chat", sub: "🌐 Everyone", icon: "🌐", count: unread["global"] || 0, last: globalMessages.slice(-1)[0] },
    ...contacts.map(c => ({
      id: `dm_${c.userId}`, name: c.name || c.userId, sub: isOnline(c.userId) ? "● Online" : "○ Offline",
      icon: null, initials: (c.name || c.userId)[0]?.toUpperCase(),
      count: unread[`dm_${c.userId}`] || 0, last: (dmMessages[c.userId] || []).slice(-1)[0],
      contactId: c.userId,
    })),
    ...groups.map(g => ({
      id: `group_${g.id}`, name: g.name, sub: `${g.members.length} members`,
      icon: "👥", count: unread[`group_${g.id}`] || 0, last: (groupMessages[g.id] || []).slice(-1)[0],
    })),
  ].sort((a, b) => (b.last?.timestamp || 0) - (a.last?.timestamp || 0));

  const managingGroup = managingGroupId ? groups.find(g => g.id === managingGroupId) : null;

  return (
    <div className="h-screen flex flex-col max-w-md mx-auto shadow-2xl overflow-hidden relative"
      style={{ background: settings.bgValue.startsWith("url") ? `${settings.bgValue} center/cover no-repeat` : settings.bgValue }}>

      {/* ── CALL OVERLAY ──────────────────────────────────────────────── */}
      <AnimatePresence>
        {callState && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex flex-col items-center justify-between py-14"
            style={{ background: "linear-gradient(180deg,#1a0533 0%,#0d0020 100%)" }}>
            <div className="text-center space-y-1 text-white">
              <p className="text-pink-300 text-xs tracking-[0.2em] uppercase">
                {callState === "calling" ? "Calling..." : callState === "incoming" ? "Incoming Call 📞" : "In Call"}
              </p>
              <p className="text-4xl font-bold">{callPeerName || "Unknown"}</p>
              {callState === "in-call" && <p className="text-pink-300 font-mono text-xl mt-1">{fmt(callDuration)}</p>}
            </div>
            <div className="relative flex items-center justify-center">
              {(callState === "calling" || callState === "incoming") && [1.3,1.6,1.9].map((s,i) => (
                <motion.div key={i} animate={{ scale: [1,s,1], opacity: [0.4,0.05,0.4] }}
                  transition={{ repeat: Infinity, duration: 2.5, delay: i * 0.4 }}
                  className="absolute w-32 h-32 rounded-full border border-pink-400" />
              ))}
              <div className="w-32 h-32 rounded-full bg-gradient-to-br from-pink-500 to-rose-600 flex items-center justify-center text-5xl shadow-2xl border-4 border-pink-400">
                {callPeerName[0]?.toUpperCase() || "?"}
              </div>
            </div>
            <div className="flex justify-center gap-10 text-white">
              {callState === "incoming" ? <>
                <div className="flex flex-col items-center gap-2">
                  <button onClick={() => cleanupCall(true)} className="w-16 h-16 rounded-full bg-red-500 text-2xl flex items-center justify-center shadow-xl">📵</button>
                  <span className="text-xs text-gray-300">Decline</span>
                </div>
                <div className="flex flex-col items-center gap-2">
                  <button onClick={answerCall} className="w-16 h-16 rounded-full bg-emerald-500 text-2xl flex items-center justify-center shadow-xl">📞</button>
                  <span className="text-xs text-gray-300">Answer</span>
                </div>
              </> : <>
                <div className="flex flex-col items-center gap-2">
                  <button onClick={toggleMute} className={`w-14 h-14 rounded-full text-xl flex items-center justify-center shadow-lg ${isMuted ? "bg-yellow-500" : "bg-gray-600"}`}>
                    {isMuted ? "🔇" : "🎙️"}
                  </button>
                  <span className="text-xs text-gray-300">{isMuted ? "Unmute" : "Mute"}</span>
                </div>
                <div className="flex flex-col items-center gap-2">
                  <button onClick={() => cleanupCall(true)} className="w-16 h-16 rounded-full bg-red-500 text-2xl flex items-center justify-center shadow-xl">📵</button>
                  <span className="text-xs text-gray-300">End</span>
                </div>
              </>}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── HEADER ────────────────────────────────────────────────────── */}
      <div className="bg-gradient-to-r from-pink-500 to-rose-400 text-white px-4 py-3 flex items-center gap-3 shrink-0 shadow-md">
        {activeConvId && activeTab === "chats" ? (
          <>
            <button onClick={() => setActiveConvId(null)} className="text-white/80 hover:text-white text-xl shrink-0">←</button>
            <div className="flex-1 min-w-0">
              <p className="font-bold text-base truncate">{convTitle()}</p>
              {activeConvId.startsWith("dm_") && (
                <p className="text-pink-100 text-xs">{isOnline(activeConvId.slice(3)) ? "● Online" : "○ Offline"}</p>
              )}
              {activeConvId.startsWith("group_") && (
                <p className="text-pink-100 text-xs">{groups.find(g => g.id === activeConvId.slice(6))?.members.length || 0} members</p>
              )}
            </div>
            {activeConvId.startsWith("dm_") && (
              <button onClick={() => { const uid = activeConvId.slice(3); const c = contacts.find(x => x.userId === uid); callContact(uid, c?.name || uid); }}
                className="bg-white/20 hover:bg-white/30 rounded-full w-9 h-9 flex items-center justify-center text-lg shrink-0">📞</button>
            )}
          </>
        ) : (
          <>
            {profile.picture
              ? <img src={profile.picture} className="w-9 h-9 rounded-full object-cover border-2 border-white/50 shrink-0" alt="" />
              : <div className="text-2xl shrink-0">💗</div>}
            <div className="flex-1 min-w-0">
              <p className="font-bold text-base leading-tight">{profile.name || "Pink Chat"}</p>
              <div className="flex items-center gap-1.5">
                <span className={`w-1.5 h-1.5 rounded-full ${wsReady ? "bg-emerald-300" : "bg-gray-400"}`} />
                <span className="text-pink-100 text-xs">{wsReady ? `${onlineUsers.length} online` : "Connecting..."}</span>
              </div>
            </div>
            <button onClick={() => navigator.clipboard.writeText(myId).catch(()=>{})}
              className="bg-white/20 hover:bg-white/30 rounded-full px-3 py-1.5 text-xs font-medium shrink-0">🔑 My Code</button>
          </>
        )}
      </div>

      {/* ── TABS ──────────────────────────────────────────────────────── */}
      <div className={`flex shrink-0 border-b ${isDark ? "bg-gray-900 border-gray-700" : "bg-white border-pink-100"}`}>
        {tabs.map(tab => (
          <button key={tab.id} onClick={() => { setActiveTab(tab.id); if (tab.id !== "chats") setActiveConvId(null); }}
            className={`flex-1 flex flex-col items-center py-2 text-xs font-semibold transition-all relative ${
              activeTab === tab.id
                ? `text-pink-500 border-b-2 border-pink-500 ${isDark ? "bg-gray-800" : "bg-pink-50"}`
                : isDark ? "text-gray-500 hover:text-gray-300" : "text-gray-400 hover:text-pink-400"}`}>
            <span className="text-base">{tab.icon}</span>
            {tab.label}
            {tab.id === "chats" && Object.values(unread).reduce((a, b) => a + b, 0) > 0 && (
              <span className="absolute top-1 right-2 w-4 h-4 bg-rose-500 text-white rounded-full text-[9px] font-bold flex items-center justify-center">
                {Math.min(Object.values(unread).reduce((a,b)=>a+b,0),99)}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* ── CONTENT ───────────────────────────────────────────────────── */}
      <div className="flex-1 overflow-y-auto min-h-0">
        <AnimatePresence mode="wait">

          {/* ── CHATS TAB ─────────────────────────────────────────────── */}
          {activeTab === "chats" && !activeConvId && (
            <motion.div key="chats-list" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="p-3 space-y-1.5">
              {allConvs.map(conv => (
                <button key={conv.id} onClick={() => { setActiveConvId(conv.id); clearUnread(conv.id); }}
                  className={`w-full flex items-center gap-3 px-3 py-3 rounded-2xl transition-all text-left ${isDark ? "bg-gray-800 hover:bg-gray-700 border border-gray-700" : "bg-white hover:bg-pink-50 border border-pink-100"} shadow-sm`}>
                  <div className="relative shrink-0">
                    <div className={`w-12 h-12 rounded-full flex items-center justify-center text-xl font-bold shadow
                      ${conv.icon ? "bg-gradient-to-br from-pink-300 to-rose-400 text-white" : "bg-gradient-to-br from-pink-200 to-rose-300 text-pink-700"}`}>
                      {conv.icon || ("initials" in conv ? conv.initials : "?")}
                    </div>
                    {"contactId" in conv && isOnline(conv.contactId as string) && (
                      <span className="absolute bottom-0 right-0 w-3 h-3 bg-emerald-400 rounded-full border-2 border-white" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between">
                      <p className={`font-semibold text-sm truncate ${tx}`}>{conv.name}</p>
                      {conv.last && <p className={`text-xs shrink-0 ml-2 ${txm}`}>{new Date(conv.last.timestamp).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"})}</p>}
                    </div>
                    <p className={`text-xs truncate mt-0.5 ${conv.last ? txm : "text-pink-400"}`}>
                      {conv.last ? `${conv.last.fromId === myId ? "You: " : ""}${conv.last.text}` : conv.sub}
                    </p>
                  </div>
                  {conv.count > 0 && (
                    <span className="shrink-0 w-5 h-5 bg-rose-500 text-white rounded-full text-xs font-bold flex items-center justify-center">{conv.count}</span>
                  )}
                </button>
              ))}
              {allConvs.length === 0 && (
                <div className={`text-center py-16 ${txm}`}>
                  <p className="text-4xl mb-2">💬</p><p className="text-sm">No chats yet.</p>
                  <p className="text-xs mt-1">Add contacts to start chatting!</p>
                </div>
              )}
            </motion.div>
          )}

          {activeTab === "chats" && activeConvId && (
            <motion.div key="chats-view" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex flex-col h-full">
              {renderMessages(convMessages())}
              <div className={`p-3 border-t shrink-0 ${isDark ? "bg-gray-900 border-gray-700" : "bg-white border-pink-100"}`}>
                <div className="flex gap-2 items-center">
                  <button onClick={() => chatImageRef.current?.click()}
                    className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 text-base transition-colors ${isDark ? "bg-gray-700 text-gray-300 hover:bg-gray-600" : "bg-pink-50 text-pink-400 hover:bg-pink-100"}`}>
                    📷
                  </button>
                  <input ref={chatImageRef} type="file" accept="image/*" className="hidden"
                    onChange={e => { const f = e.target.files?.[0]; if (f) { sendImage(f); e.target.value = ""; } }} />
                  <Input value={input} onChange={e => setInput(e.target.value)} onKeyDown={e => e.key === "Enter" && sendMessage()}
                    placeholder="Message... 💗" className={inpCls + " flex-1"} />
                  <button onClick={sendMessage} className="w-10 h-10 rounded-full bg-gradient-to-br from-pink-500 to-rose-500 text-white flex items-center justify-center shrink-0 shadow-md">
                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="w-4 h-4">
                      <path d="M3.478 2.405a.75.75 0 00-.926.94l2.432 7.905H13.5a.75.75 0 010 1.5H4.984l-2.432 7.905a.75.75 0 00.926.94 60.519 60.519 0 0018.445-8.986.75.75 0 000-1.218A60.517 60.517 0 003.478 2.405z"/>
                    </svg>
                  </button>
                </div>
              </div>
            </motion.div>
          )}

          {/* ── CONTACTS TAB ──────────────────────────────────────────── */}
          {activeTab === "contacts" && (
            <motion.div key="contacts" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="p-4 space-y-4">

              {/* ── Status Stories ── */}
              {(() => {
                const contactIds = new Set(contacts.map(c => c.userId));
                const visiblePosts = statusPosts.filter(s => s.fromId === myId || contactIds.has(s.fromId));
                const byUser: Record<string, StatusPost[]> = {};
                visiblePosts.forEach(s => { (byUser[s.fromId] = byUser[s.fromId] || []).push(s); });
                const users = Object.keys(byUser);
                if (users.length === 0) return null;
                return (
                  <div>
                    <p className="text-xs font-semibold text-pink-500 uppercase tracking-wide mb-2">Status</p>
                    <div className="flex gap-3 overflow-x-auto pb-1 -mx-1 px-1">
                      {users.map(uid => {
                        const latest = byUser[uid][byUser[uid].length - 1];
                        const name = uid === myId ? "You" : (contacts.find(c => c.userId === uid)?.name || uid);
                        return (
                          <button key={uid} onClick={() => setViewingStatus(latest)}
                            className="flex flex-col items-center gap-1 shrink-0 w-14">
                            <div className="w-13 h-13 rounded-full p-0.5 bg-gradient-to-br from-pink-400 to-rose-500">
                              <div className="w-full h-full rounded-full overflow-hidden bg-gray-200 w-12 h-12 flex items-center justify-center">
                                {latest.mediaType === "image"
                                  ? <img src={latest.mediaUrl} className="w-full h-full object-cover" alt="" />
                                  : <span className="text-2xl">🎬</span>}
                              </div>
                            </div>
                            <p className="text-xs truncate w-full text-center" style={{ maxWidth: 56 }}>{name}</p>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {/* ── Status Viewer Modal ── */}
              <AnimatePresence>
                {viewingStatus && (
                  <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                    className="fixed inset-0 z-50 bg-black flex flex-col items-center justify-center"
                    onClick={() => setViewingStatus(null)}>
                    <button className="absolute top-4 right-4 text-white text-2xl">✕</button>
                    <p className="absolute top-4 left-4 text-white text-sm font-semibold">
                      {viewingStatus.fromId === myId ? "You" : contacts.find(c => c.userId === viewingStatus.fromId)?.name || viewingStatus.fromName}
                    </p>
                    {viewingStatus.mediaType === "image"
                      ? <img src={viewingStatus.mediaUrl} className="max-w-full max-h-[80vh] object-contain rounded-xl" alt="" onClick={e => e.stopPropagation()} />
                      : <video src={viewingStatus.mediaUrl} controls className="max-w-full max-h-[80vh] rounded-xl" onClick={e => e.stopPropagation()} />}
                    {viewingStatus.caption && <p className="text-white text-sm mt-3 px-6 text-center">{viewingStatus.caption}</p>}
                  </motion.div>
                )}
              </AnimatePresence>

              {/* My Code */}
              <div className={`rounded-2xl p-4 border ${card}`}>
                <p className="text-xs font-semibold text-pink-500 uppercase tracking-wide mb-2">Your Friend Code</p>
                <div className={`flex items-center gap-2 rounded-xl px-3 py-2 ${isDark ? "bg-gray-700" : "bg-pink-50"}`}>
                  <code className={`flex-1 text-xs font-mono truncate ${tx}`}>{myId}</code>
                  <button onClick={() => navigator.clipboard.writeText(myId).catch(()=>{})}
                    className="text-xs bg-pink-500 text-white rounded-full px-3 py-1 shrink-0 font-medium">Copy</button>
                </div>
                <p className={`text-xs mt-2 ${txm}`}>Share this code so friends can add you.</p>
              </div>

              {/* Add Contact */}
              <div className={`rounded-2xl p-4 border ${card}`}>
                <p className="text-xs font-semibold text-pink-500 uppercase tracking-wide mb-2">Add Contact</p>
                <div className="flex gap-2">
                  <Input value={newContactCode} onChange={e => { setNewContactCode(e.target.value); setContactError(""); }}
                    onKeyDown={e => e.key === "Enter" && addContact()}
                    placeholder="Paste friend code..." className={inpCls + " flex-1"} />
                  <Button onClick={addContact} className="bg-gradient-to-r from-pink-500 to-rose-500 text-white rounded-full px-4 shrink-0">Add</Button>
                </div>
                {contactError && <p className="text-rose-400 text-xs mt-1.5">{contactError}</p>}
              </div>

              {/* Contact list */}
              {contacts.length === 0 ? (
                <div className={`text-center py-8 ${txm}`}><p className="text-3xl mb-2">👤</p><p className="text-sm">No contacts yet.</p></div>
              ) : contacts.map(c => {
                const ou = onlineUsers.find(u => u.userId === c.userId);
                const pres = ou?.presence || "offline";
                const presColor = pres === "online" ? "text-emerald-500" : pres === "busy" ? "text-yellow-500" : pres === "not in the mood" ? "text-purple-400" : txm;
                const dotColor = pres === "online" ? "bg-emerald-400" : pres === "busy" ? "bg-yellow-400" : pres === "not in the mood" ? "bg-purple-400" : "bg-gray-300";
                return (
                <div key={c.userId} className={`flex items-center gap-3 px-4 py-3 rounded-2xl border ${card}`}>
                  <div className="relative shrink-0">
                    <div className="w-11 h-11 rounded-full bg-gradient-to-br from-pink-300 to-rose-400 text-white font-bold flex items-center justify-center text-base shadow">
                      {(c.name || c.userId)[0]?.toUpperCase()}
                    </div>
                    {ou && <span className={`absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 border-white ${dotColor}`} />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className={`font-semibold text-sm truncate ${tx}`}>{c.name || c.userId}</p>
                    <p className={`text-xs capitalize ${presColor}`}>{ou ? `● ${pres}` : "○ Offline"}</p>
                  </div>
                  <div className="flex gap-2 shrink-0">
                    <button onClick={() => callContact(c.userId, c.name || c.userId)}
                      className="w-8 h-8 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center text-sm hover:bg-emerald-200 transition-colors">📞</button>
                    <button onClick={() => openDM(c.userId)}
                      className="w-8 h-8 rounded-full bg-pink-100 text-pink-600 flex items-center justify-center text-sm hover:bg-pink-200 transition-colors">💬</button>
                    <button onClick={() => setContacts(p => p.filter(x => x.userId !== c.userId))}
                      className="w-8 h-8 rounded-full bg-gray-100 text-gray-400 flex items-center justify-center text-sm hover:bg-red-100 hover:text-red-400 transition-colors">✕</button>
                  </div>
                </div>
              );})}
            </motion.div>
          )}

          {/* ── GROUPS TAB ────────────────────────────────────────────── */}
          {activeTab === "groups" && !managingGroupId && (
            <motion.div key="groups" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="p-4 space-y-3">
              <Button onClick={() => setShowCreateGroup(v => !v)}
                className="w-full bg-gradient-to-r from-pink-500 to-rose-500 text-white rounded-full shadow-md">
                {showCreateGroup ? "✕ Cancel" : "+ New Group"}
              </Button>

              {showCreateGroup && (
                <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} className={`rounded-2xl p-4 border space-y-3 ${card}`}>
                  <Input value={newGroupName} onChange={e => setNewGroupName(e.target.value)} placeholder="Group name..." className={inpCls} />
                  <p className="text-xs font-semibold text-pink-500 uppercase tracking-wide">Add Members</p>
                  {contacts.length === 0 && <p className={`text-xs ${txm}`}>Add contacts first to include them.</p>}
                  {contacts.map(c => (
                    <label key={c.userId} className={`flex items-center gap-3 cursor-pointer rounded-xl px-3 py-2 ${isDark ? "hover:bg-gray-700" : "hover:bg-pink-50"}`}>
                      <input type="checkbox" checked={newGroupMembers.has(c.userId)}
                        onChange={e => setNewGroupMembers(p => { const n = new Set(p); e.target.checked ? n.add(c.userId) : n.delete(c.userId); return n; })}
                        className="accent-pink-500 w-4 h-4" />
                      <div className="w-8 h-8 rounded-full bg-pink-200 text-pink-600 font-bold flex items-center justify-center text-sm">
                        {(c.name || c.userId)[0]?.toUpperCase()}
                      </div>
                      <span className={`text-sm font-medium ${tx}`}>{c.name || c.userId}</span>
                    </label>
                  ))}
                  <Button onClick={createGroup} disabled={!newGroupName.trim()}
                    className="w-full bg-gradient-to-r from-pink-500 to-rose-500 text-white rounded-full disabled:opacity-40">Create Group 👥</Button>
                </motion.div>
              )}

              {groups.length === 0 && !showCreateGroup && (
                <div className={`text-center py-12 ${txm}`}><p className="text-4xl mb-2">👥</p><p className="text-sm">No groups yet.</p></div>
              )}
              {groups.map(g => (
                <div key={g.id} className={`flex items-center gap-3 px-4 py-3 rounded-2xl border ${card}`}>
                  <div className="w-11 h-11 rounded-full bg-gradient-to-br from-pink-400 to-rose-500 text-white font-bold flex items-center justify-center text-lg shadow shrink-0">
                    {g.name[0]?.toUpperCase()}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className={`font-semibold text-sm truncate ${tx}`}>{g.name}</p>
                    <p className={`text-xs ${txm}`}>{g.members.length} member{g.members.length !== 1 ? "s" : ""}</p>
                  </div>
                  <div className="flex gap-2 shrink-0">
                    <button onClick={() => setManagingGroupId(g.id)}
                      className="w-8 h-8 rounded-full bg-pink-100 text-pink-600 flex items-center justify-center text-sm hover:bg-pink-200">⚙️</button>
                    <button onClick={() => openGroup(g.id)}
                      className={`w-8 h-8 rounded-full bg-pink-500 text-white flex items-center justify-center text-sm hover:bg-pink-600 relative`}>
                      💬
                      {(unread[`group_${g.id}`] || 0) > 0 && (
                        <span className="absolute -top-1 -right-1 w-4 h-4 bg-rose-500 text-white rounded-full text-[9px] font-bold flex items-center justify-center">
                          {unread[`group_${g.id}`]}
                        </span>
                      )}
                    </button>
                  </div>
                </div>
              ))}
            </motion.div>
          )}

          {/* ── GROUP MANAGEMENT ──────────────────────────────────────── */}
          {activeTab === "groups" && managingGroupId && managingGroup && (
            <motion.div key="group-manage" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="p-4 space-y-4">
              <button onClick={() => setManagingGroupId(null)} className={`text-sm font-medium ${isDark ? "text-pink-400" : "text-pink-500"} flex items-center gap-1`}>
                ← Back to Groups
              </button>
              <div className={`rounded-2xl p-4 border ${card} space-y-3`}>
                <p className="font-bold text-base text-pink-500">{managingGroup.name}</p>
                <p className="text-xs font-semibold text-pink-500 uppercase tracking-wide">Members ({managingGroup.members.length})</p>
                {managingGroup.members.map(uid => {
                  const c = contacts.find(x => x.userId === uid);
                  const name = uid === myId ? (myName + " (You)") : (c?.name || uid);
                  return (
                    <div key={uid} className="flex items-center gap-3">
                      <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold shadow ${isOnline(uid) ? "bg-gradient-to-br from-emerald-300 to-teal-400 text-white" : "bg-pink-200 text-pink-600"}`}>
                        {name[0]?.toUpperCase()}
                      </div>
                      <span className={`flex-1 text-sm ${tx}`}>{name}</span>
                      {uid !== myId && (
                        <button onClick={() => removeMemberFromGroup(managingGroup.id, uid)}
                          className="text-xs text-rose-400 hover:text-rose-600 px-2 py-1 rounded-full hover:bg-rose-50 transition-colors">Remove</button>
                      )}
                    </div>
                  );
                })}
                <div className="border-t border-pink-100 pt-3 mt-2">
                  <p className="text-xs font-semibold text-pink-500 uppercase tracking-wide mb-2">Add from Contacts</p>
                  {contacts.filter(c => !managingGroup.members.includes(c.userId)).length === 0 && (
                    <p className={`text-xs ${txm}`}>All contacts are already members.</p>
                  )}
                  {contacts.filter(c => !managingGroup.members.includes(c.userId)).map(c => (
                    <div key={c.userId} className="flex items-center gap-3 py-1.5">
                      <div className="w-8 h-8 rounded-full bg-pink-200 text-pink-600 font-bold flex items-center justify-center text-sm">{(c.name||c.userId)[0]?.toUpperCase()}</div>
                      <span className={`flex-1 text-sm ${tx}`}>{c.name || c.userId}</span>
                      <button onClick={() => addMemberToGroup(managingGroup.id, c.userId)}
                        className="text-xs bg-pink-500 text-white rounded-full px-3 py-1">Add</button>
                    </div>
                  ))}
                </div>
              </div>
              <Button onClick={() => { openGroup(managingGroup.id); setManagingGroupId(null); }}
                className="w-full bg-gradient-to-r from-pink-500 to-rose-500 text-white rounded-full">Open Chat 💬</Button>
              <Button variant="outline" onClick={() => { setGroups(p => p.filter(g => g.id !== managingGroupId)); setManagingGroupId(null); }}
                className="w-full border-rose-200 text-rose-400 rounded-full hover:bg-rose-50">Delete Group</Button>
            </motion.div>
          )}

          {/* ── SETTINGS TAB ──────────────────────────────────────────── */}
          {activeTab === "settings" && (
            <motion.div key="settings" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="p-4 space-y-4">

              {/* Presence */}
              <div className={`rounded-2xl p-4 border ${card} space-y-3`}>
                <p className="text-xs font-semibold text-pink-500 uppercase tracking-wide">My Status</p>
                <div className="grid grid-cols-2 gap-2">
                  {(["online", "busy", "offline", "not in the mood"] as Presence[]).map(p => {
                    const emojis: Record<string,string> = { online: "🟢", busy: "🟡", offline: "⚫", "not in the mood": "🟣" };
                    return (
                      <button key={p} onClick={() => setUserPresence(p)}
                        className={`flex items-center gap-2 px-3 py-2.5 rounded-xl text-sm font-medium border-2 transition-all capitalize ${
                          userPresence === p
                            ? `border-pink-500 ${isDark ? "bg-gray-700" : "bg-pink-50"}`
                            : `border-transparent ${isDark ? "hover:bg-gray-700" : "hover:bg-gray-50"}`}`}>
                        <span>{emojis[p]}</span>
                        <span className={tx}>{p}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className={`rounded-2xl p-4 border ${card} space-y-3`}>
                <p className="text-xs font-semibold text-pink-500 uppercase tracking-wide">Chat Background</p>
                <div className="grid grid-cols-4 gap-2">
                  {BG_PRESETS.map(p => (
                    <button key={p.value} onClick={() => setSettings(s => ({ ...s, bgValue: p.value }))}
                      className={`rounded-xl h-12 border-2 transition-all ${settings.bgValue === p.value ? "border-pink-500 scale-95" : "border-transparent hover:border-pink-300"}`}
                      style={{ background: p.value.startsWith("url") ? "#ccc" : p.value }} title={p.label} />
                  ))}
                </div>
                <button onClick={() => bgImageRef.current?.click()}
                  className={`w-full border-2 border-dashed rounded-xl py-3 text-sm font-medium flex items-center justify-center gap-2 transition-all ${isDark ? "border-gray-600 text-gray-400 hover:border-pink-400" : "border-pink-200 text-pink-500 hover:border-pink-400 hover:bg-pink-50"}`}>
                  🖼️ Upload custom background
                </button>
                <input ref={bgImageRef} type="file" accept="image/*" className="hidden"
                  onChange={e => { const f = e.target.files?.[0]; if (!f) return; const r = new FileReader(); r.onload = ev => setSettings(s => ({ ...s, bgValue: `url("${ev.target?.result}")` })); r.readAsDataURL(f); e.target.value = ""; }} />
              </div>

              <div className={`rounded-2xl p-4 border ${card} space-y-3`}>
                <p className="text-xs font-semibold text-pink-500 uppercase tracking-wide">Ringtone</p>
                <div className={`flex items-center gap-3 rounded-xl px-3 py-2 ${isDark ? "bg-gray-700" : "bg-pink-50"}`}>
                  <span className="text-xl">🎵</span>
                  <div className="flex-1 min-w-0">
                    <p className={`text-sm font-medium truncate ${tx}`}>{settings.ringtoneName || "Default tone"}</p>
                  </div>
                  {settings.ringtone && <button onClick={() => setSettings(s => ({ ...s, ringtone: null, ringtoneName: "" }))} className="text-xs text-rose-400">Remove</button>}
                </div>
                <button onClick={() => ringtoneFileRef.current?.click()}
                  className={`w-full border-2 border-dashed rounded-xl py-3 text-sm font-medium flex items-center justify-center gap-2 transition-all ${isDark ? "border-gray-600 text-gray-400 hover:border-pink-400" : "border-pink-200 text-pink-500 hover:border-pink-400 hover:bg-pink-50"}`}>
                  🎶 Upload ringtone (MP3, M4A, WAV...)
                </button>
                <input ref={ringtoneFileRef} type="file" accept="audio/*" className="hidden"
                  onChange={e => { const f = e.target.files?.[0]; if (!f) return; const r = new FileReader(); r.onload = ev => setSettings(s => ({ ...s, ringtone: ev.target?.result as string, ringtoneName: f.name })); r.readAsDataURL(f); e.target.value = ""; }} />
                {settings.ringtone && <audio controls src={settings.ringtone} className="w-full h-8 rounded-full" />}
              </div>
            </motion.div>
          )}

          {/* ── PROFILE TAB ───────────────────────────────────────────── */}
          {activeTab === "profile" && (
            <motion.div key="profile" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="p-4 space-y-4">
              <div className="flex flex-col items-center gap-3 pt-2">
                <div className="relative w-24 h-24 rounded-full cursor-pointer group" onClick={() => profilePicRef.current?.click()}>
                  {profileDraft.picture
                    ? <><img src={profileDraft.picture} className="w-24 h-24 rounded-full object-cover border-4 border-pink-300 shadow-xl" alt="" />
                        <div className="absolute inset-0 rounded-full bg-black/30 opacity-0 group-hover:opacity-100 flex items-center justify-center"><span className="text-white text-xs font-semibold">Change</span></div></>
                    : <div className={`w-24 h-24 rounded-full border-4 border-pink-200 shadow-xl flex flex-col items-center justify-center gap-1 ${isDark ? "bg-gray-700" : "bg-gradient-to-br from-pink-100 to-rose-100"}`}>
                        <span className="text-3xl">📷</span><span className="text-pink-400 text-xs">Upload</span></div>}
                </div>
                <input ref={profilePicRef} type="file" accept="image/*" className="hidden"
                  onChange={e => { const f = e.target.files?.[0]; if (!f) return; const r = new FileReader(); r.onload = ev => setProfileDraft(p => ({ ...p, picture: ev.target?.result as string })); r.readAsDataURL(f); }} />
              </div>

              <div className={`rounded-2xl p-4 border ${card} space-y-3`}>
                <div>
                  <label className="block text-xs font-semibold text-pink-500 uppercase tracking-wide mb-1.5">Display Name</label>
                  <Input value={profileDraft.name} onChange={e => setProfileDraft(p => ({ ...p, name: e.target.value }))} placeholder="Your name..." className={inpCls} />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-pink-500 uppercase tracking-wide mb-1.5">Bio</label>
                  <textarea value={profileDraft.bio} onChange={e => setProfileDraft(p => ({ ...p, bio: e.target.value }))}
                    placeholder="Tell everyone about yourself... 💕" rows={3} maxLength={120}
                    className={`w-full rounded-md border px-3 py-2 text-sm placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-pink-300 resize-none ${isDark ? "bg-gray-700 border-gray-600 text-gray-100" : "bg-pink-50 border-pink-200"}`} />
                </div>
              </div>

              <Button onClick={() => { setProfile(profileDraft); setProfileSaved(true); setTimeout(() => setProfileSaved(false), 2500); }}
                className="w-full bg-gradient-to-r from-pink-500 to-rose-500 text-white rounded-full py-3 shadow-md font-semibold">
                <AnimatePresence mode="wait">
                  {profileSaved
                    ? <motion.span key="s" initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }}>✅ Saved!</motion.span>
                    : <motion.span key="n" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>Save Profile 💗</motion.span>}
                </AnimatePresence>
              </Button>

              {/* Status post section */}
              <div className={`rounded-2xl p-4 border ${card} space-y-3`}>
                <p className="text-xs font-semibold text-pink-500 uppercase tracking-wide">Post Status 📸</p>
                {statusDraft ? (
                  <div className="relative rounded-xl overflow-hidden bg-black">
                    {statusDraft.type === "image"
                      ? <img src={statusDraft.url} className="w-full max-h-48 object-cover" alt="" />
                      : <video src={statusDraft.url} controls className="w-full max-h-48" />}
                    <button onClick={() => setStatusDraft(null)} className="absolute top-2 right-2 bg-black/60 text-white rounded-full w-7 h-7 flex items-center justify-center text-xs">✕</button>
                  </div>
                ) : (
                  <button onClick={() => statusFileRef.current?.click()}
                    className={`w-full border-2 border-dashed rounded-xl py-5 flex flex-col items-center gap-1.5 transition-all ${isDark ? "border-gray-600 text-gray-400 hover:border-pink-500" : "border-pink-200 text-pink-400 hover:border-pink-400"}`}>
                    <span className="text-2xl">🖼️</span><span className="text-sm font-medium">Add photo or video</span>
                  </button>
                )}
                <input ref={statusFileRef} type="file" accept="image/*,video/*" className="hidden"
                  onChange={e => { const f = e.target.files?.[0]; if (!f) return; const r = new FileReader(); r.onload = ev => setStatusDraft({ url: ev.target?.result as string, type: f.type.startsWith("video/") ? "video" : "image" }); r.readAsDataURL(f); e.target.value = ""; }} />
                <Input value={statusCaption} onChange={e => setStatusCaption(e.target.value)} placeholder="Caption..." className={inpCls} />
                <Button onClick={postStatus} disabled={!statusDraft}
                  className="w-full bg-gradient-to-r from-pink-500 to-rose-500 text-white rounded-full disabled:opacity-40">Share with Everyone 🌍</Button>
              </div>
            </motion.div>
          )}

        </AnimatePresence>
      </div>
    </div>
  );
}
