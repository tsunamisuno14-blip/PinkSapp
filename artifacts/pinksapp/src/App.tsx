import { useState, useRef, useEffect, useCallback } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { motion, AnimatePresence } from "framer-motion";

type Tab = "chat" | "status" | "online" | "settings" | "profile";
type CallState = "calling" | "incoming" | "in-call" | null;

interface ChatMsg { id: string; fromId: string; fromName: string; text: string; timestamp: number; }
interface StatusPost { id: string; fromId: string; fromName: string; mediaUrl: string; mediaType: "image" | "video"; caption: string; timestamp: number; }
interface OnlineUser { userId: string; name: string; }
interface Profile { name: string; bio: string; picture: string | null; }
interface AppSettings { bgValue: string; ringtone: string | null; ringtoneName: string; notificationsOn: boolean; }

const BG_PRESETS = [
  { label: "Pink", value: "linear-gradient(135deg,#fff0f6 0%,#fce7f3 100%)" },
  { label: "Rose", value: "linear-gradient(135deg,#fff1f2 0%,#ffe4e6 100%)" },
  { label: "Lavender", value: "linear-gradient(135deg,#f5f3ff 0%,#ede9fe 100%)" },
  { label: "Mint", value: "linear-gradient(135deg,#f0fdf4 0%,#dcfce7 100%)" },
  { label: "Sky", value: "linear-gradient(135deg,#f0f9ff 0%,#e0f2fe 100%)" },
  { label: "Cream", value: "linear-gradient(135deg,#fffbeb 0%,#fef3c7 100%)" },
  { label: "Dark", value: "linear-gradient(135deg,#1e1b2e 0%,#2d1b4e 100%)" },
  { label: "Black", value: "#0a0a0a" },
];

const ICE = [{ urls: "stun:stun.l.google.com:19302" }, { urls: "stun:stun1.l.google.com:19302" }];

async function compressImage(dataUrl: string): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxW = 900;
      const scale = Math.min(1, maxW / img.width);
      const c = document.createElement("canvas");
      c.width = img.width * scale; c.height = img.height * scale;
      c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL("image/jpeg", 0.78));
    };
    img.src = dataUrl;
  });
}

function requestNotifPermission() {
  if ("Notification" in window && Notification.permission === "default") {
    Notification.requestPermission();
  }
}

function showNotif(title: string, body: string) {
  if ("Notification" in window && Notification.permission === "granted" && document.hidden) {
    new Notification(title, { body, icon: "https://em-content.zobj.net/source/google/350/sparkling-heart_1f496.png" });
  }
}

export default function PinkChatApp() {
  const [activeTab, setActiveTab] = useState<Tab>("chat");
  const [chat, setChat] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState("");
  const [statusPosts, setStatusPosts] = useState<StatusPost[]>([]);
  const [onlineUsers, setOnlineUsers] = useState<OnlineUser[]>([]);
  const [profile, setProfile] = useState<Profile>({ name: "", bio: "", picture: null });
  const [profileDraft, setProfileDraft] = useState<Profile>({ name: "", bio: "", picture: null });
  const [profileSaved, setProfileSaved] = useState(false);
  const [settings, setSettings] = useState<AppSettings>({ bgValue: BG_PRESETS[0].value, ringtone: null, ringtoneName: "", notificationsOn: true });
  const [wsReady, setWsReady] = useState(false);
  const [myId] = useState(() => "user_" + Math.random().toString(36).slice(2, 8));
  const [callState, setCallState] = useState<CallState>(null);
  const [callFrom, setCallFrom] = useState<{ id: string; name: string } | null>(null);
  const [callDuration, setCallDuration] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [statusDraft, setStatusDraft] = useState<{ url: string; type: "image" | "video" } | null>(null);
  const [statusCaption, setStatusCaption] = useState("");
  const [bgDragOver, setBgDragOver] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const ringtoneAudioRef = useRef<HTMLAudioElement | null>(null);
  const ringIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const callTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pendingOfferRef = useRef<RTCSessionDescriptionInit | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const profilePicRef = useRef<HTMLInputElement>(null);
  const statusFileRef = useRef<HTMLInputElement>(null);
  const ringtoneFileRef = useRef<HTMLInputElement>(null);
  const bgImageRef = useRef<HTMLInputElement>(null);

  const myName = profile.name || myId;

  // ── WS SETUP ─────────────────────────────────────────────────────
  useEffect(() => {
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${proto}//${window.location.host}/api/ws`);
    wsRef.current = ws;

    ws.onopen = () => {
      ws.send(JSON.stringify({ type: "register", userId: myId, name: myName }));
      setWsReady(true);
      requestNotifPermission();
    };

    ws.onmessage = (ev) => {
      let msg: Record<string, unknown>;
      try { msg = JSON.parse(ev.data); } catch { return; }
      const type = msg.type as string;

      if (type === "welcome") {
        const history = (msg.chatHistory as ChatMsg[]) || [];
        const statuses = (msg.statusHistory as StatusPost[]) || [];
        const users = (msg.onlineUsers as OnlineUser[]) || [];
        setChat(history);
        setStatusPosts(statuses);
        setOnlineUsers(users);
        return;
      }
      if (type === "chat") {
        const m = msg as unknown as ChatMsg;
        setChat((p) => [...p, m]);
        if (m.fromId !== myId) showNotif(m.fromName, m.text);
        return;
      }
      if (type === "user-joined" || type === "user-left" || type === "online-users") {
        setOnlineUsers((msg.onlineUsers as OnlineUser[]) || []);
        return;
      }
      if (type === "call-announce") {
        const fromId = msg.fromId as string;
        const fromName = msg.fromName as string;
        if (fromId === myId) return;
        setCallFrom({ id: fromId, name: fromName });
        setCallState("incoming");
        startRingtone();
        showNotif("📞 Incoming Call", `${fromName} is calling...`);
        return;
      }
      if (type === "call-end") {
        if (msg.fromId !== myId) cleanupCall(false);
        return;
      }
      if (type === "signal") {
        const sig = msg.signal as Record<string, unknown>;
        const fromId = msg.from as string;
        const fromName = msg.fromName as string;
        if (sig.type === "offer") {
          pendingOfferRef.current = sig as RTCSessionDescriptionInit;
          setCallFrom((prev) => prev || { id: fromId, name: fromName });
          return;
        }
        if (sig.type === "answer" && pcRef.current) {
          pcRef.current.setRemoteDescription(new RTCSessionDescription(sig as RTCSessionDescriptionInit));
          setCallState("in-call");
          return;
        }
        if (sig.type === "ice" && pcRef.current) {
          pcRef.current.addIceCandidate(new RTCIceCandidate(sig.candidate as RTCIceCandidateInit)).catch(() => {});
          return;
        }
      }
      if (type === "status") {
        const s = msg as unknown as StatusPost;
        setStatusPosts((p) => {
          if (p.find((x) => x.id === s.id)) return p;
          return [s, ...p];
        });
        if (s.fromId !== myId) showNotif(`📸 ${s.fromName} posted a status`, s.caption || "New photo");
        return;
      }
    };
    ws.onerror = () => setWsReady(false);
    ws.onclose = () => setWsReady(false);
    return () => ws.close();
  }, [myId]);

  // Re-register when name changes
  useEffect(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "update-name", name: myName }));
    }
  }, [myName]);

  // Call timer
  useEffect(() => {
    if (callState === "in-call") {
      callTimerRef.current = setInterval(() => setCallDuration((d) => d + 1), 1000);
    } else {
      clearInterval(callTimerRef.current!);
      setCallDuration(0);
    }
    return () => clearInterval(callTimerRef.current!);
  }, [callState]);

  useEffect(() => { messagesEndRef.current?.scrollIntoView({ behavior: "smooth" }); }, [chat]);
  useEffect(() => { if (activeTab === "profile") { setProfileDraft(profile); setProfileSaved(false); } }, [activeTab]);

  // ── RINGTONE ─────────────────────────────────────────────────────
  const startRingtone = () => {
    if (settings.ringtone) {
      const a = new Audio(settings.ringtone);
      a.loop = true;
      a.play().catch(() => {});
      ringtoneAudioRef.current = a;
    } else {
      // Generate a simple ring using Web Audio
      const play = () => {
        try {
          const ctx = new AudioContext();
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.connect(gain); gain.connect(ctx.destination);
          osc.frequency.value = 480;
          gain.gain.setValueAtTime(0.3, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4);
          osc.start(); osc.stop(ctx.currentTime + 0.4);
        } catch { /* ignore */ }
      };
      play();
      ringIntervalRef.current = setInterval(play, 1500);
    }
  };

  const stopRingtone = () => {
    ringtoneAudioRef.current?.pause();
    ringtoneAudioRef.current = null;
    clearInterval(ringIntervalRef.current!);
    ringIntervalRef.current = null;
  };

  // ── WEBRTC ───────────────────────────────────────────────────────
  const sendSignal = useCallback((toId: string, signal: unknown) => {
    wsRef.current?.send(JSON.stringify({ type: "signal", to: toId, signal }));
  }, []);

  const makePc = useCallback((peerId: string) => {
    const pc = new RTCPeerConnection({ iceServers: ICE });
    pcRef.current = pc;
    pc.onicecandidate = (e) => { if (e.candidate) sendSignal(peerId, { type: "ice", candidate: e.candidate }); };
    pc.ontrack = (e) => {
      const audio = remoteAudioRef.current || new Audio();
      audio.autoplay = true;
      audio.srcObject = e.streams[0];
      remoteAudioRef.current = audio;
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "connected") setCallState("in-call");
      if (pc.connectionState === "disconnected" || pc.connectionState === "failed") cleanupCall(false);
    };
    return pc;
  }, [sendSignal]);

  const startCall = async () => {
    setCallFrom(null);
    setCallState("calling");
    wsRef.current?.send(JSON.stringify({ type: "call-announce" }));
    // WebRTC offer will be sent once someone answers (we receive their signal)
  };

  const answerCall = async () => {
    stopRingtone();
    setCallState("in-call");
    const peerId = callFrom?.id;
    if (!peerId) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      localStreamRef.current = stream;
      const pc = makePc(peerId);
      stream.getTracks().forEach((t) => pc.addTrack(t, stream));
      if (pendingOfferRef.current) {
        await pc.setRemoteDescription(new RTCSessionDescription(pendingOfferRef.current));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        sendSignal(peerId, { type: "answer", sdp: answer.sdp });
        pendingOfferRef.current = null;
      } else {
        // No offer yet — we need to send offer ourselves (caller accepted while calling)
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        sendSignal(peerId, { type: "offer", sdp: offer.sdp });
      }
    } catch {
      setChat((p) => [...p, { id: Date.now().toString(), fromId: "system", fromName: "System", text: "⚠️ Mic access denied.", timestamp: Date.now() }]);
      cleanupCall(false);
    }
  };

  const cleanupCall = (broadcast = true) => {
    stopRingtone();
    if (broadcast) wsRef.current?.send(JSON.stringify({ type: "call-end" }));
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    if (remoteAudioRef.current) { remoteAudioRef.current.srcObject = null; }
    pcRef.current?.close();
    pcRef.current = null;
    setCallState(null);
    setCallFrom(null);
    setIsMuted(false);
    pendingOfferRef.current = null;
  };

  // ── CHAT ─────────────────────────────────────────────────────────
  const sendMessage = () => {
    if (!input.trim()) return;
    const msg: ChatMsg = { id: Date.now().toString(), fromId: myId, fromName: myName, text: input, timestamp: Date.now() };
    wsRef.current?.send(JSON.stringify({ type: "chat", ...msg }));
    setInput("");
  };

  // ── STATUS ───────────────────────────────────────────────────────
  const handleStatusFile = (file: File) => {
    const isVideo = file.type.startsWith("video/");
    const reader = new FileReader();
    reader.onload = (e) => setStatusDraft({ url: e.target?.result as string, type: isVideo ? "video" : "image" });
    reader.readAsDataURL(file);
  };

  const postStatus = async () => {
    if (!statusDraft) return;
    let mediaUrl = statusDraft.url;
    if (statusDraft.type === "image") mediaUrl = await compressImage(mediaUrl);
    const post: StatusPost = {
      id: Date.now().toString(), fromId: myId, fromName: myName,
      mediaUrl, mediaType: statusDraft.type, caption: statusCaption, timestamp: Date.now(),
    };
    wsRef.current?.send(JSON.stringify({ type: "status", ...post }));
    setStatusDraft(null);
    setStatusCaption("");
  };

  // ── SETTINGS ─────────────────────────────────────────────────────
  const handleRingtoneFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = (e) => setSettings((s) => ({ ...s, ringtone: e.target?.result as string, ringtoneName: file.name }));
    reader.readAsDataURL(file);
  };

  const handleBgImage = (file: File) => {
    const reader = new FileReader();
    reader.onload = (e) => setSettings((s) => ({ ...s, bgValue: `url("${e.target?.result}")` }));
    reader.readAsDataURL(file);
  };

  const toggleMute = () => {
    localStreamRef.current?.getAudioTracks().forEach((t) => { t.enabled = isMuted; });
    setIsMuted((m) => !m);
  };

  const fmt = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

  const isDark = settings.bgValue === "#0a0a0a" || settings.bgValue.includes("1e1b2e");
  const textBase = isDark ? "text-gray-100" : "text-gray-800";
  const textMuted = isDark ? "text-gray-400" : "text-gray-500";
  const cardBg = isDark ? "bg-gray-800 border-gray-700" : "bg-white border-pink-100";
  const inputBg = isDark ? "bg-gray-700 border-gray-600 text-gray-100 placeholder:text-gray-400" : "bg-pink-50 border-pink-200";

  const tabs: { id: Tab; icon: string; label: string }[] = [
    { id: "chat", icon: "💬", label: "Chat" },
    { id: "status", icon: "📸", label: "Status" },
    { id: "online", icon: "🌐", label: "Online" },
    { id: "settings", icon: "⚙️", label: "Settings" },
    { id: "profile", icon: "🌸", label: "Profile" },
  ];

  return (
    <div
      className="h-screen flex flex-col max-w-md mx-auto shadow-2xl overflow-hidden relative"
      style={{ background: settings.bgValue.startsWith("url") ? `${settings.bgValue} center/cover no-repeat` : settings.bgValue }}
    >
      {/* ── CALL OVERLAY ──────────────────────────────────────────── */}
      <AnimatePresence>
        {callState && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex flex-col items-center justify-between py-14 text-white"
            style={{ background: "linear-gradient(180deg,#1a0533 0%,#0d0020 100%)" }}>

            <div className="text-center space-y-1">
              <p className="text-pink-300 text-xs tracking-[0.2em] uppercase">
                {callState === "calling" ? "Calling everyone..." : callState === "incoming" ? "Incoming Call 📞" : "In Call"}
              </p>
              <p className="text-4xl font-bold">{callFrom?.name || "Pink Chat"}</p>
              {callState === "in-call" && <p className="text-pink-300 font-mono text-lg">{fmt(callDuration)}</p>}
            </div>

            <div className="relative flex items-center justify-center">
              {(callState === "calling" || callState === "incoming") && [1.3, 1.6, 1.9].map((s, i) => (
                <motion.div key={i} animate={{ scale: [1, s, 1], opacity: [0.4, 0.05, 0.4] }}
                  transition={{ repeat: Infinity, duration: 2.5, delay: i * 0.4 }}
                  className="absolute w-32 h-32 rounded-full border border-pink-400" />
              ))}
              <div className="w-32 h-32 rounded-full bg-gradient-to-br from-pink-500 to-rose-600 flex items-center justify-center text-5xl shadow-2xl border-4 border-pink-400">
                {callFrom ? "💗" : "📞"}
              </div>
            </div>

            <div className="space-y-6 w-full px-10">
              {callState === "incoming" ? (
                <div className="flex justify-center gap-10">
                  <div className="flex flex-col items-center gap-2">
                    <button onClick={() => cleanupCall(true)} className="w-16 h-16 rounded-full bg-red-500 hover:bg-red-600 flex items-center justify-center text-2xl transition-all shadow-lg">📵</button>
                    <span className="text-xs text-gray-300">Decline</span>
                  </div>
                  <div className="flex flex-col items-center gap-2">
                    <button onClick={answerCall} className="w-16 h-16 rounded-full bg-emerald-500 hover:bg-emerald-600 flex items-center justify-center text-2xl transition-all shadow-lg">📞</button>
                    <span className="text-xs text-gray-300">Answer</span>
                  </div>
                </div>
              ) : (
                <div className="flex justify-center gap-8">
                  <div className="flex flex-col items-center gap-2">
                    <button onClick={toggleMute} className={`w-14 h-14 rounded-full flex items-center justify-center text-xl shadow-lg transition-all ${isMuted ? "bg-yellow-500" : "bg-gray-600 hover:bg-gray-500"}`}>
                      {isMuted ? "🔇" : "🎙️"}
                    </button>
                    <span className="text-xs text-gray-300">{isMuted ? "Unmute" : "Mute"}</span>
                  </div>
                  <div className="flex flex-col items-center gap-2">
                    <button onClick={() => cleanupCall(true)} className="w-16 h-16 rounded-full bg-red-500 hover:bg-red-600 flex items-center justify-center text-2xl shadow-lg">📵</button>
                    <span className="text-xs text-gray-300">End</span>
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── HEADER ────────────────────────────────────────────────── */}
      <div className="bg-gradient-to-r from-pink-500 to-rose-400 text-white px-4 py-3 flex items-center justify-between shrink-0 shadow-md">
        <div className="flex items-center gap-2.5">
          {profile.picture ? (
            <img src={profile.picture} className="w-9 h-9 rounded-full object-cover border-2 border-white/50 shadow" alt="" />
          ) : <div className="text-2xl">💗</div>}
          <div>
            <p className="font-bold text-base leading-tight">{profile.name || "Pink Chat"}</p>
            <div className="flex items-center gap-1.5">
              <span className={`w-1.5 h-1.5 rounded-full ${wsReady ? "bg-emerald-300" : "bg-gray-400"}`} />
              <span className="text-pink-100 text-xs">{wsReady ? `${onlineUsers.length} online` : "Connecting..."}</span>
            </div>
          </div>
        </div>
        <button onClick={startCall}
          className="bg-white/20 hover:bg-white/30 text-white rounded-full px-3 py-1.5 text-sm font-medium transition-all flex items-center gap-1.5">
          📞 <span className="text-xs">Call All</span>
        </button>
      </div>

      {/* ── TABS ──────────────────────────────────────────────────── */}
      <div className={`flex shrink-0 border-b shadow-sm ${isDark ? "bg-gray-900 border-gray-700" : "bg-white border-pink-100"}`}>
        {tabs.map((tab) => (
          <button key={tab.id} onClick={() => setActiveTab(tab.id)}
            className={`flex-1 flex flex-col items-center py-2 text-xs font-semibold transition-all ${
              activeTab === tab.id
                ? `text-pink-500 border-b-2 border-pink-500 ${isDark ? "bg-gray-800" : "bg-pink-50"}`
                : isDark ? "text-gray-500 hover:text-gray-300" : "text-gray-400 hover:text-pink-400"
            }`}>
            <span className="text-base">{tab.icon}</span>
            {tab.label}
          </button>
        ))}
      </div>

      {/* ── CONTENT ───────────────────────────────────────────────── */}
      <div className="flex-1 overflow-y-auto min-h-0">
        <AnimatePresence mode="wait">

          {/* CHAT */}
          {activeTab === "chat" && (
            <motion.div key="chat" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex flex-col h-full">
              <div className="flex-1 p-3 space-y-2 overflow-y-auto min-h-0">
                {chat.length === 0 && (
                  <div className={`text-center py-8 ${textMuted}`}>
                    <p className="text-3xl mb-2">💬</p>
                    <p className="text-sm">No messages yet.</p>
                    <p className="text-xs mt-1">Say hello to everyone! 💕</p>
                  </div>
                )}
                {chat.map((msg) => {
                  const isMe = msg.fromId === myId;
                  const isSystem = msg.fromId === "system";
                  return (
                    <motion.div key={msg.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}
                      className={`flex items-end gap-2 ${isMe ? "justify-end" : isSystem ? "justify-center" : "justify-start"}`}>
                      {isSystem && <p className={`text-xs ${textMuted} py-0.5`}>{msg.text}</p>}
                      {!isSystem && !isMe && (
                        <>
                          <div className="w-7 h-7 rounded-full bg-pink-200 flex items-center justify-center text-sm shrink-0 font-bold text-pink-600">
                            {msg.fromName[0]?.toUpperCase()}
                          </div>
                          <div className="max-w-[72%]">
                            <p className="text-xs text-pink-400 mb-0.5 ml-1 font-medium">{msg.fromName}</p>
                            <div className={`px-3.5 py-2 rounded-2xl rounded-bl-sm shadow-sm text-sm ${isDark ? "bg-gray-700 text-gray-100" : "bg-white text-gray-800 border border-pink-100"}`}>
                              {msg.text}
                            </div>
                          </div>
                        </>
                      )}
                      {!isSystem && isMe && (
                        <div className="max-w-[72%] flex items-end gap-1.5">
                          <div className="bg-gradient-to-br from-pink-500 to-rose-500 text-white px-3.5 py-2 rounded-2xl rounded-br-sm shadow-sm text-sm">
                            {msg.text}
                          </div>
                          {profile.picture
                            ? <img src={profile.picture} className="w-6 h-6 rounded-full object-cover border border-pink-300 shrink-0" alt="" />
                            : <div className="w-6 h-6 rounded-full bg-pink-400 flex items-center justify-center text-xs text-white shrink-0 font-bold">{myName[0]?.toUpperCase()}</div>
                          }
                        </div>
                      )}
                    </motion.div>
                  );
                })}
                <div ref={messagesEndRef} />
              </div>
              <div className={`p-3 border-t shrink-0 ${isDark ? "bg-gray-900 border-gray-700" : "bg-white border-pink-100"}`}>
                <div className="flex gap-2">
                  <Input value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => e.key === "Enter" && sendMessage()}
                    placeholder="Message everyone... 💗" className={`rounded-full text-sm ${inputBg}`} />
                  <Button onClick={sendMessage} className="bg-gradient-to-r from-pink-500 to-rose-500 text-white rounded-full w-10 h-10 p-0 shrink-0 shadow-md">
                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="w-4 h-4">
                      <path d="M3.478 2.405a.75.75 0 00-.926.94l2.432 7.905H13.5a.75.75 0 010 1.5H4.984l-2.432 7.905a.75.75 0 00.926.94 60.519 60.519 0 0018.445-8.986.75.75 0 000-1.218A60.517 60.517 0 003.478 2.405z" />
                    </svg>
                  </Button>
                </div>
              </div>
            </motion.div>
          )}

          {/* STATUS */}
          {activeTab === "status" && (
            <motion.div key="status" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="p-4 space-y-4">
              <Card className={cardBg}>
                <CardContent className="p-4 space-y-3">
                  <p className="text-xs font-semibold text-pink-500 uppercase tracking-wide">Share a moment 📸</p>
                  {statusDraft ? (
                    <div className="relative rounded-xl overflow-hidden bg-black">
                      {statusDraft.type === "image"
                        ? <img src={statusDraft.url} className="w-full max-h-56 object-cover" alt="" />
                        : <video src={statusDraft.url} controls className="w-full max-h-56" />}
                      <button onClick={() => setStatusDraft(null)} className="absolute top-2 right-2 bg-black/60 text-white rounded-full w-7 h-7 flex items-center justify-center text-xs">✕</button>
                    </div>
                  ) : (
                    <button onClick={() => statusFileRef.current?.click()}
                      className={`w-full border-2 border-dashed rounded-xl py-7 flex flex-col items-center gap-2 transition-all ${isDark ? "border-gray-600 text-gray-400 hover:border-pink-500" : "border-pink-200 text-pink-400 hover:border-pink-400 hover:bg-pink-50"}`}>
                      <span className="text-3xl">🖼️</span>
                      <span className="text-sm font-medium">Tap to add photo or video</span>
                    </button>
                  )}
                  <input ref={statusFileRef} type="file" accept="image/*,video/*" className="hidden"
                    onChange={(e) => { const f = e.target.files?.[0]; if (f) handleStatusFile(f); e.target.value = ""; }} />
                  <Input value={statusCaption} onChange={(e) => setStatusCaption(e.target.value)} placeholder="Add a caption... 💕"
                    className={`text-sm ${inputBg}`} />
                  <Button onClick={postStatus} disabled={!statusDraft}
                    className="w-full bg-gradient-to-r from-pink-500 to-rose-500 text-white rounded-full disabled:opacity-40 shadow-md">
                    Post to Everyone 🌍
                  </Button>
                </CardContent>
              </Card>

              {statusPosts.length === 0 ? (
                <div className={`text-center py-10 ${textMuted}`}>
                  <p className="text-4xl mb-2">🌸</p><p className="text-sm">No status posts yet.</p>
                </div>
              ) : statusPosts.map((post) => (
                <motion.div key={post.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
                  <Card className={`${cardBg} overflow-hidden`}>
                    <div className={`flex items-center gap-2.5 px-4 pt-3 pb-2`}>
                      <div className="w-9 h-9 rounded-full bg-gradient-to-br from-pink-300 to-rose-400 flex items-center justify-center text-base font-bold text-white shrink-0">
                        {post.fromName[0]?.toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <p className={`font-semibold text-sm truncate ${textBase}`}>{post.fromId === myId ? "You" : post.fromName}</p>
                        <p className={`text-xs ${textMuted}`}>{new Date(post.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</p>
                      </div>
                    </div>
                    <div className="bg-black">
                      {post.mediaType === "image" && post.mediaUrl
                        ? <img src={post.mediaUrl} className="w-full max-h-80 object-cover" alt={post.caption} />
                        : post.mediaType === "video" && post.mediaUrl
                          ? <video src={post.mediaUrl} controls className="w-full max-h-80" />
                          : <div className="h-32 flex items-center justify-center text-gray-500 text-sm">🎬 Video post</div>}
                    </div>
                    {post.caption && <div className={`px-4 py-2.5 text-sm ${textBase}`}>{post.caption}</div>}
                  </Card>
                </motion.div>
              ))}
            </motion.div>
          )}

          {/* ONLINE */}
          {activeTab === "online" && (
            <motion.div key="online" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="p-4 space-y-3">
              <p className={`text-xs font-semibold uppercase tracking-wide ${textMuted}`}>
                {onlineUsers.length} {onlineUsers.length === 1 ? "person" : "people"} online right now
              </p>
              {onlineUsers.length === 0 ? (
                <div className={`text-center py-12 ${textMuted}`}>
                  <p className="text-4xl mb-2">🌐</p><p className="text-sm">No one else online yet.</p>
                  <p className="text-xs mt-1">Share the app link to invite friends!</p>
                </div>
              ) : onlineUsers.map((u) => (
                <motion.div key={u.userId} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }}>
                  <Card className={cardBg}>
                    <CardContent className="p-3.5 flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-gradient-to-br from-pink-400 to-rose-500 flex items-center justify-center text-white font-bold text-base shadow">
                        {u.name[0]?.toUpperCase()}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className={`font-semibold text-sm truncate ${textBase}`}>{u.userId === myId ? `${u.name} (You)` : u.name}</p>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                          <span className={`text-xs ${textMuted}`}>Online</span>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                </motion.div>
              ))}

              <div className={`rounded-xl p-3 mt-4 ${isDark ? "bg-gray-800 border border-gray-700" : "bg-pink-50 border border-pink-100"}`}>
                <p className={`text-xs font-semibold text-pink-500 mb-1`}>Your ID</p>
                <div className="flex items-center gap-2">
                  <code className={`text-xs flex-1 truncate ${isDark ? "text-gray-300" : "text-gray-600"}`}>{myId}</code>
                  <button onClick={() => { navigator.clipboard.writeText(myId).catch(() => {}); }}
                    className="text-xs bg-pink-500 text-white rounded-full px-3 py-1 shrink-0">Copy</button>
                </div>
              </div>
            </motion.div>
          )}

          {/* SETTINGS */}
          {activeTab === "settings" && (
            <motion.div key="settings" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="p-4 space-y-4">

              {/* Background */}
              <Card className={cardBg}>
                <CardContent className="p-4 space-y-3">
                  <p className={`text-xs font-semibold text-pink-500 uppercase tracking-wide`}>Chat Background</p>
                  <div className="grid grid-cols-4 gap-2">
                    {BG_PRESETS.map((preset) => (
                      <button key={preset.value} onClick={() => setSettings((s) => ({ ...s, bgValue: preset.value }))}
                        className={`rounded-xl h-12 transition-all border-2 ${settings.bgValue === preset.value ? "border-pink-500 scale-95" : "border-transparent hover:border-pink-300"}`}
                        style={{ background: preset.value.startsWith("url") ? "#ccc" : preset.value }}
                        title={preset.label}>
                        {settings.bgValue === preset.value && <span className="text-xs">✓</span>}
                      </button>
                    ))}
                  </div>
                  <button onClick={() => bgImageRef.current?.click()}
                    className={`w-full border-2 border-dashed rounded-xl py-3 text-sm font-medium transition-all flex items-center justify-center gap-2
                    ${isDark ? "border-gray-600 text-gray-400 hover:border-pink-400" : "border-pink-200 text-pink-500 hover:border-pink-400 hover:bg-pink-50"}`}>
                    🖼️ Upload custom background
                  </button>
                  <input ref={bgImageRef} type="file" accept="image/*" className="hidden"
                    onChange={(e) => { const f = e.target.files?.[0]; if (f) handleBgImage(f); e.target.value = ""; }} />
                </CardContent>
              </Card>

              {/* Ringtone */}
              <Card className={cardBg}>
                <CardContent className="p-4 space-y-3">
                  <p className={`text-xs font-semibold text-pink-500 uppercase tracking-wide`}>Ringtone</p>
                  <div className={`rounded-xl p-3 flex items-center gap-3 ${isDark ? "bg-gray-700" : "bg-pink-50"}`}>
                    <span className="text-xl">🎵</span>
                    <div className="flex-1 min-w-0">
                      <p className={`text-sm font-medium truncate ${textBase}`}>{settings.ringtoneName || "Default tone"}</p>
                      <p className={`text-xs ${textMuted}`}>{settings.ringtone ? "Custom uploaded" : "Built-in ring"}</p>
                    </div>
                    {settings.ringtone && (
                      <button onClick={() => setSettings((s) => ({ ...s, ringtone: null, ringtoneName: "" }))}
                        className="text-xs text-rose-400 hover:text-rose-600 shrink-0">Remove</button>
                    )}
                  </div>
                  <button onClick={() => ringtoneFileRef.current?.click()}
                    className={`w-full border-2 border-dashed rounded-xl py-3 text-sm font-medium transition-all flex items-center justify-center gap-2
                    ${isDark ? "border-gray-600 text-gray-400 hover:border-pink-400" : "border-pink-200 text-pink-500 hover:border-pink-400 hover:bg-pink-50"}`}>
                    🎶 Upload ringtone (MP3, WAV, etc.)
                  </button>
                  <input ref={ringtoneFileRef} type="file" accept="audio/*" className="hidden"
                    onChange={(e) => { const f = e.target.files?.[0]; if (f) handleRingtoneFile(f); e.target.value = ""; }} />
                  {settings.ringtone && (
                    <audio controls src={settings.ringtone} className="w-full h-8 rounded-full" />
                  )}
                </CardContent>
              </Card>

              {/* Notifications */}
              <Card className={cardBg}>
                <CardContent className="p-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className={`text-sm font-semibold ${textBase}`}>Notifications</p>
                      <p className={`text-xs ${textMuted}`}>Get alerts for new messages & calls</p>
                    </div>
                    <button onClick={() => { requestNotifPermission(); setSettings((s) => ({ ...s, notificationsOn: !s.notificationsOn })); }}
                      className={`w-12 h-6 rounded-full transition-all relative ${settings.notificationsOn ? "bg-pink-500" : isDark ? "bg-gray-600" : "bg-gray-200"}`}>
                      <div className={`w-5 h-5 bg-white rounded-full absolute top-0.5 transition-all shadow ${settings.notificationsOn ? "right-0.5" : "left-0.5"}`} />
                    </button>
                  </div>
                </CardContent>
              </Card>
            </motion.div>
          )}

          {/* PROFILE */}
          {activeTab === "profile" && (
            <motion.div key="profile" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="p-4 space-y-4">
              <div className="flex flex-col items-center gap-3 pt-2">
                <div className="relative w-24 h-24 rounded-full cursor-pointer group" onClick={() => profilePicRef.current?.click()}>
                  {profileDraft.picture
                    ? <>
                        <img src={profileDraft.picture} className="w-24 h-24 rounded-full object-cover border-4 border-pink-300 shadow-xl" alt="" />
                        <div className="absolute inset-0 rounded-full bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                          <span className="text-white text-xs font-semibold">Change</span>
                        </div>
                      </>
                    : <div className={`w-24 h-24 rounded-full border-4 border-pink-200 shadow-xl flex flex-col items-center justify-center gap-1 group-hover:from-pink-200 transition-all ${isDark ? "bg-gray-700" : "bg-gradient-to-br from-pink-100 to-rose-100"}`}>
                        <span className="text-pink-400 text-3xl">📷</span>
                        <span className="text-pink-400 text-xs">Upload</span>
                      </div>
                  }
                </div>
                <input ref={profilePicRef} type="file" accept="image/*" className="hidden"
                  onChange={(e) => { const f = e.target.files?.[0]; if (!f) return; const r = new FileReader(); r.onload = (ev) => setProfileDraft((p) => ({ ...p, picture: ev.target?.result as string })); r.readAsDataURL(f); }} />
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" onClick={() => profilePicRef.current?.click()} className="rounded-full border-pink-200 text-pink-600 hover:bg-pink-50 text-xs px-4">📁 Choose</Button>
                  {profileDraft.picture && <Button variant="outline" size="sm" onClick={() => setProfileDraft((p) => ({ ...p, picture: null }))} className="rounded-full border-rose-200 text-rose-400 text-xs px-3">Remove</Button>}
                </div>
              </div>

              <Card className={cardBg}>
                <CardContent className="p-4 space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-pink-500 mb-1.5 uppercase tracking-wide">Display Name</label>
                    <Input value={profileDraft.name} onChange={(e) => setProfileDraft((p) => ({ ...p, name: e.target.value }))}
                      placeholder="Your name..." className={`${inputBg}`} />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-pink-500 mb-1.5 uppercase tracking-wide">Bio</label>
                    <textarea value={profileDraft.bio} onChange={(e) => setProfileDraft((p) => ({ ...p, bio: e.target.value }))}
                      placeholder="Tell everyone about yourself... 💕" rows={3} maxLength={120}
                      className={`w-full rounded-md border px-3 py-2 text-sm placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-pink-300 resize-none ${inputBg}`} />
                    <p className={`text-right text-xs ${textMuted} mt-0.5`}>{profileDraft.bio.length}/120</p>
                  </div>
                </CardContent>
              </Card>

              <Button onClick={() => { setProfile(profileDraft); setProfileSaved(true); setTimeout(() => setProfileSaved(false), 2500); }}
                className="w-full bg-gradient-to-r from-pink-500 to-rose-500 text-white rounded-full py-3 shadow-md font-semibold">
                <AnimatePresence mode="wait">
                  {profileSaved
                    ? <motion.span key="s" initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }}>✅ Saved!</motion.span>
                    : <motion.span key="n" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>Save Profile 💗</motion.span>}
                </AnimatePresence>
              </Button>
            </motion.div>
          )}

        </AnimatePresence>
      </div>
    </div>
  );
}
