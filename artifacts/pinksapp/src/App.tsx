import { useState, useRef, useEffect, useCallback } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { motion, AnimatePresence } from "framer-motion";

type Tab = "chats" | "contacts" | "groups" | "status" | "profile";
type CallState = "calling" | "incoming" | "in-call" | null;

interface Message {
  id: number;
  text: string;
  sender: "me" | "system" | "other";
  name?: string;
  avatar?: string;
}

interface Contact {
  id: number;
  name: string;
  avatar: string;
  status?: string;
  userId?: string; // real peer userId for WS routing
}

interface Group {
  id: number;
  name: string;
  members: string[];
}

interface Profile {
  name: string;
  bio: string;
  username: string;
  picture: string | null;
}

interface StatusPost {
  id: string;
  authorName: string;
  authorPic: string | null;
  mediaUrl: string;
  mediaType: "image" | "video";
  caption: string;
  timestamp: number;
  mine: boolean;
}

const ICE_SERVERS = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
];

const defaultContacts: Contact[] = [
  { id: 1, name: "Ava", avatar: "💗", status: "Online" },
  { id: 2, name: "Jay", avatar: "😎", status: "Away" },
  { id: 3, name: "Mia", avatar: "🌸", status: "Online" },
];

const defaultGroups: Group[] = [
  { id: 1, name: "Besties 💕", members: ["Ava", "Jay", "Mia"] },
];

const defaultMessages: Message[] = [
  { id: 1, text: "Welcome to Pink Chat 💗", sender: "system" },
  { id: 2, text: "Hey! How are you? 🌸", sender: "other", name: "Ava", avatar: "💗" },
  { id: 3, text: "I'm doing great, thanks for asking! 💕", sender: "me" },
];

export default function PinkChatApp() {
  const [activeTab, setActiveTab] = useState<Tab>("chats");
  const [contacts, setContacts] = useState<Contact[]>(defaultContacts);
  const [groups, setGroups] = useState<Group[]>(defaultGroups);
  const [messages, setMessages] = useState<Message[]>(defaultMessages);
  const [input, setInput] = useState("");
  const [newContact, setNewContact] = useState("");
  const [newGroup, setNewGroup] = useState("");

  // Identity & pairing
  const [myId] = useState(() => "user_" + Math.floor(Math.random() * 100000));
  const [pairCode, setPairCode] = useState("");
  const [connectedPeers, setConnectedPeers] = useState<Set<string>>(new Set());
  const [showMyCode, setShowMyCode] = useState(false);
  const [codeCopied, setCodeCopied] = useState(false);
  const [wsReady, setWsReady] = useState(false);

  // Call state
  const [callState, setCallState] = useState<CallState>(null);
  const [callPeerId, setCallPeerId] = useState("");
  const [callPeerName, setCallPeerName] = useState("");
  const [isMuted, setIsMuted] = useState(false);
  const [callDuration, setCallDuration] = useState(0);

  // Status
  const [statusPosts, setStatusPosts] = useState<StatusPost[]>([]);
  const [statusCaption, setStatusCaption] = useState("");
  const [statusDraft, setStatusDraft] = useState<{ url: string; type: "image" | "video" } | null>(null);

  // Profile
  const [profile, setProfile] = useState<Profile>({ name: "", bio: "", username: "", picture: null });
  const [profileDraft, setProfileDraft] = useState<Profile>({ name: "", bio: "", username: "", picture: null });
  const [saved, setSaved] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  // Refs
  const wsRef = useRef<WebSocket | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const callTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const profileFileRef = useRef<HTMLInputElement>(null);
  const statusFileRef = useRef<HTMLInputElement>(null);

  // ─── WEBSOCKET SETUP ───────────────────────────────────────────────
  useEffect(() => {
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = `${protocol}//${window.location.host}/api/ws`;
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      ws.send(JSON.stringify({ type: "register", userId: myId, name: profile.name || myId }));
      setWsReady(true);
    };

    ws.onmessage = (event) => {
      let msg: Record<string, unknown>;
      try { msg = JSON.parse(event.data); } catch { return; }

      const type = msg.type as string;

      if (type === "registered") return;

      if (type === "message") {
        const fromId = msg.from as string;
        const fromName = (msg.fromName as string) || fromId;
        const text = msg.text as string;
        const id = msg.id as number;
        const contact = contacts.find((c) => c.userId === fromId);
        setMessages((prev) => [
          ...prev,
          { id, text, sender: "other", name: contact?.name || fromName, avatar: contact?.avatar || "💬" },
        ]);
        return;
      }

      if (type === "signal") {
        const fromId = msg.from as string;
        const fromName = (msg.fromName as string) || fromId;
        const signal = msg.signal as Record<string, unknown>;

        if (signal.type === "offer") {
          // Incoming call
          setCallPeerId(fromId);
          setCallPeerName(fromName);
          setCallState("incoming");
          // Store offer for when user answers
          (window as unknown as Record<string, unknown>).__pendingOffer = signal;
          return;
        }
        if (signal.type === "answer" && pcRef.current) {
          pcRef.current.setRemoteDescription(new RTCSessionDescription(signal as RTCSessionDescriptionInit));
          return;
        }
        if (signal.type === "ice" && pcRef.current) {
          pcRef.current.addIceCandidate(new RTCIceCandidate(signal.candidate as RTCIceCandidateInit));
          return;
        }
        if (signal.type === "end-call") {
          cleanupCall();
          return;
        }
      }

      if (type === "status") {
        const post: StatusPost = {
          id: msg.id as string,
          authorName: (msg.fromName as string) || (msg.from as string),
          authorPic: null,
          mediaUrl: msg.mediaUrl as string,
          mediaType: msg.mediaType as "image" | "video",
          caption: (msg.caption as string) || "",
          timestamp: msg.timestamp as number,
          mine: false,
        };
        setStatusPosts((prev) => [post, ...prev]);
      }
    };

    ws.onerror = () => setWsReady(false);
    ws.onclose = () => setWsReady(false);

    return () => { ws.close(); };
  }, [myId]);

  // Re-register when profile name changes
  useEffect(() => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "register", userId: myId, name: profile.name || myId }));
    }
  }, [profile.name, myId]);

  // Call timer
  useEffect(() => {
    if (callState === "in-call") {
      callTimerRef.current = setInterval(() => setCallDuration((d) => d + 1), 1000);
    } else {
      if (callTimerRef.current) clearInterval(callTimerRef.current);
      setCallDuration(0);
    }
    return () => { if (callTimerRef.current) clearInterval(callTimerRef.current); };
  }, [callState]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  useEffect(() => {
    if (activeTab === "profile") {
      setProfileDraft(profile);
      setSaved(false);
    }
  }, [activeTab]);

  // ─── WEBRTC HELPERS ────────────────────────────────────────────────
  const sendSignal = useCallback((toId: string, signal: unknown) => {
    wsRef.current?.send(JSON.stringify({
      type: "signal",
      to: toId,
      fromName: profile.name || myId,
      signal,
    }));
  }, [myId, profile.name]);

  const createPeerConnection = useCallback((peerId: string): RTCPeerConnection => {
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    pcRef.current = pc;

    pc.onicecandidate = (e) => {
      if (e.candidate) sendSignal(peerId, { type: "ice", candidate: e.candidate });
    };

    pc.ontrack = (e) => {
      if (!remoteAudioRef.current) {
        const audio = new Audio();
        audio.autoplay = true;
        remoteAudioRef.current = audio;
      }
      remoteAudioRef.current.srcObject = e.streams[0];
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "disconnected" || pc.connectionState === "failed") {
        cleanupCall();
      }
    };

    return pc;
  }, [sendSignal]);

  const startCall = useCallback(async (contact: Contact) => {
    if (!contact.userId) {
      // Simulated call for offline contacts
      setCallPeerName(contact.name);
      setCallState("calling");
      setTimeout(() => setCallState("in-call"), 1500);
      setTimeout(() => cleanupCall(), 30000);
      return;
    }

    setCallPeerName(contact.name);
    setCallPeerId(contact.userId);
    setCallState("calling");

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      localStreamRef.current = stream;
      const pc = createPeerConnection(contact.userId);
      stream.getTracks().forEach((t) => pc.addTrack(t, stream));

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      sendSignal(contact.userId, { type: "offer", sdp: offer.sdp });

      // Auto-transition to in-call after timeout (other side may auto-answer)
      setTimeout(() => {
        if (pcRef.current && pcRef.current.connectionState !== "connected") {
          setCallState("in-call");
        }
      }, 2000);
    } catch {
      setMessages((prev) => [...prev, { id: Date.now(), text: "⚠️ Microphone access denied.", sender: "system" }]);
      cleanupCall();
    }
  }, [createPeerConnection, sendSignal]);

  const answerCall = useCallback(async () => {
    if (!callPeerId) return;
    setCallState("in-call");

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      localStreamRef.current = stream;
      const pc = createPeerConnection(callPeerId);
      stream.getTracks().forEach((t) => pc.addTrack(t, stream));

      const pendingOffer = (window as unknown as Record<string, unknown>).__pendingOffer as RTCSessionDescriptionInit;
      if (pendingOffer) {
        await pc.setRemoteDescription(new RTCSessionDescription(pendingOffer));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        sendSignal(callPeerId, { type: "answer", sdp: answer.sdp });
      }
    } catch {
      setMessages((prev) => [...prev, { id: Date.now(), text: "⚠️ Microphone access denied.", sender: "system" }]);
      cleanupCall();
    }
  }, [callPeerId, createPeerConnection, sendSignal]);

  const cleanupCall = () => {
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = null;
      remoteAudioRef.current = null;
    }
    pcRef.current?.close();
    pcRef.current = null;
    setCallState(null);
    setCallPeerId("");
    setCallPeerName("");
    setIsMuted(false);
    delete (window as unknown as Record<string, unknown>).__pendingOffer;
  };

  const endCall = () => {
    if (callPeerId) sendSignal(callPeerId, { type: "end-call" });
    cleanupCall();
  };

  const toggleMute = () => {
    if (localStreamRef.current) {
      localStreamRef.current.getAudioTracks().forEach((t) => { t.enabled = isMuted; });
      setIsMuted((m) => !m);
    }
  };

  const formatDuration = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

  // ─── MESSAGING ─────────────────────────────────────────────────────
  const sendMessage = () => {
    if (!input.trim()) return;
    const id = Date.now();
    setMessages((prev) => [...prev, { id, text: input, sender: "me" }]);

    // Send to all connected real peers
    connectedPeers.forEach((peerId) => {
      wsRef.current?.send(JSON.stringify({
        type: "message",
        to: peerId,
        fromName: profile.name || myId,
        text: input,
        id,
      }));
    });

    // Simulate reply for offline contacts
    if (connectedPeers.size === 0) {
      const replies = ["That's so cute! 💗", "Totally agree! 🌸", "Love that for you! 💕", "OMG yes!! 😍", "You're the best! 💖"];
      setTimeout(() => {
        setMessages((prev) => [...prev, { id: Date.now(), text: replies[Math.floor(Math.random() * replies.length)], sender: "other", name: "Ava", avatar: "💗" }]);
      }, 1200);
    }
    setInput("");
  };

  // ─── PAIRING ───────────────────────────────────────────────────────
  const connectToUser = () => {
    if (!pairCode.trim() || pairCode === myId) return;
    const peerId = pairCode.trim();
    setConnectedPeers((prev) => new Set([...prev, peerId]));
    setContacts((prev) => {
      if (prev.find((c) => c.userId === peerId)) return prev;
      return [...prev, { id: Date.now(), name: "Friend " + peerId.slice(-4), avatar: "🤝", status: "Online", userId: peerId }];
    });
    setMessages((prev) => [...prev, { id: Date.now(), text: `Connected with Friend ${peerId.slice(-4)}! Say hi 👋`, sender: "system" }]);
    setPairCode("");
  };

  const addContact = () => {
    if (!newContact.trim()) return;
    setContacts((prev) => [...prev, { id: Date.now(), name: newContact, avatar: "✨", status: "Online" }]);
    setNewContact("");
  };

  const addGroup = () => {
    if (!newGroup.trim()) return;
    setGroups((prev) => [...prev, { id: Date.now(), name: newGroup, members: [] }]);
    setNewGroup("");
  };

  // ─── STATUS ────────────────────────────────────────────────────────
  const handleStatusFile = (file: File) => {
    const type = file.type.startsWith("video/") ? "video" : "image";
    const reader = new FileReader();
    reader.onload = (e) => setStatusDraft({ url: e.target?.result as string, type });
    reader.readAsDataURL(file);
  };

  const postStatus = () => {
    if (!statusDraft) return;
    const post: StatusPost = {
      id: Date.now().toString(),
      authorName: profile.name || "Me",
      authorPic: profile.picture,
      mediaUrl: statusDraft.url,
      mediaType: statusDraft.type,
      caption: statusCaption,
      timestamp: Date.now(),
      mine: true,
    };
    setStatusPosts((prev) => [post, ...prev]);
    // Broadcast metadata (not the media itself due to size)
    wsRef.current?.send(JSON.stringify({
      type: "status",
      fromName: profile.name || myId,
      mediaType: statusDraft.type,
      mediaUrl: "", // too large to send over WS
      caption: statusCaption,
      id: post.id,
    }));
    setStatusDraft(null);
    setStatusCaption("");
  };

  // ─── PROFILE PHOTO ─────────────────────────────────────────────────
  const handleProfileFile = (file: File) => {
    if (!file.type.startsWith("image/")) return;
    const reader = new FileReader();
    reader.onload = (e) => setProfileDraft((p) => ({ ...p, picture: e.target?.result as string }));
    reader.readAsDataURL(file);
  };

  const saveProfile = () => {
    setProfile(profileDraft);
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
  };

  const copyMyCode = () => {
    navigator.clipboard.writeText(myId).catch(() => {});
    setCodeCopied(true);
    setTimeout(() => setCodeCopied(false), 2000);
  };

  const tabs: { id: Tab; label: string; icon: string }[] = [
    { id: "chats", label: "Chats", icon: "💬" },
    { id: "contacts", label: "Contacts", icon: "👥" },
    { id: "groups", label: "Groups", icon: "💕" },
    { id: "status", label: "Status", icon: "📸" },
    { id: "profile", label: "Profile", icon: "🌸" },
  ];

  return (
    <div className="h-screen flex flex-col bg-pink-50 max-w-md mx-auto relative shadow-2xl overflow-hidden">

      {/* ── CALL OVERLAY ─────────────────────────────────────────── */}
      <AnimatePresence>
        {callState && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-gradient-to-b from-gray-900 to-black flex flex-col items-center justify-between py-16 text-white"
          >
            <div className="text-center">
              <p className="text-pink-300 text-xs tracking-widest uppercase mb-2">
                {callState === "calling" ? "Calling..." : callState === "incoming" ? "Incoming Call" : "In Call"}
              </p>
              <p className="text-3xl font-bold">{callPeerName}</p>
              {callState === "in-call" && (
                <p className="text-pink-300 text-sm mt-1 font-mono">{formatDuration(callDuration)}</p>
              )}
            </div>

            {/* Avatar ring */}
            <div className="relative flex items-center justify-center">
              {callState === "calling" && (
                <>
                  <motion.div animate={{ scale: [1, 1.3, 1], opacity: [0.5, 0.1, 0.5] }} transition={{ repeat: Infinity, duration: 2 }}
                    className="absolute w-48 h-48 rounded-full border-2 border-pink-400" />
                  <motion.div animate={{ scale: [1, 1.5, 1], opacity: [0.3, 0.05, 0.3] }} transition={{ repeat: Infinity, duration: 2, delay: 0.4 }}
                    className="absolute w-48 h-48 rounded-full border-2 border-pink-300" />
                </>
              )}
              {profile.picture || callState === "incoming" ? (
                <div className="w-32 h-32 rounded-full bg-gradient-to-br from-pink-500 to-rose-500 flex items-center justify-center text-5xl shadow-2xl border-4 border-pink-400">
                  💗
                </div>
              ) : (
                <div className="w-32 h-32 rounded-full bg-gradient-to-br from-pink-500 to-rose-500 flex items-center justify-center text-5xl shadow-2xl border-4 border-pink-400">
                  💗
                </div>
              )}
            </div>

            {/* Call controls */}
            <div className="space-y-4 w-full px-12">
              {callState === "incoming" ? (
                <div className="flex gap-6 justify-center">
                  <div className="flex flex-col items-center gap-2">
                    <button onClick={endCall} className="w-16 h-16 rounded-full bg-red-500 hover:bg-red-600 flex items-center justify-center text-2xl shadow-lg transition-all">
                      📵
                    </button>
                    <span className="text-xs text-gray-300">Decline</span>
                  </div>
                  <div className="flex flex-col items-center gap-2">
                    <button onClick={answerCall} className="w-16 h-16 rounded-full bg-emerald-500 hover:bg-emerald-600 flex items-center justify-center text-2xl shadow-lg transition-all">
                      📞
                    </button>
                    <span className="text-xs text-gray-300">Answer</span>
                  </div>
                </div>
              ) : (
                <div className="flex gap-6 justify-center">
                  <div className="flex flex-col items-center gap-2">
                    <button onClick={toggleMute} className={`w-14 h-14 rounded-full flex items-center justify-center text-xl shadow-lg transition-all ${isMuted ? "bg-yellow-500" : "bg-gray-700 hover:bg-gray-600"}`}>
                      {isMuted ? "🔇" : "🎙️"}
                    </button>
                    <span className="text-xs text-gray-300">{isMuted ? "Unmute" : "Mute"}</span>
                  </div>
                  <div className="flex flex-col items-center gap-2">
                    <button onClick={endCall} className="w-16 h-16 rounded-full bg-red-500 hover:bg-red-600 flex items-center justify-center text-2xl shadow-lg transition-all">
                      📵
                    </button>
                    <span className="text-xs text-gray-300">End Call</span>
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── HEADER ───────────────────────────────────────────────── */}
      <div className="bg-gradient-to-r from-pink-500 to-rose-400 text-white px-4 py-3.5 flex items-center justify-between shadow-md shrink-0">
        <div className="flex items-center gap-3">
          {profile.picture ? (
            <img src={profile.picture} alt="profile" className="w-9 h-9 rounded-full object-cover border-2 border-white/60 shadow" />
          ) : (
            <div className="text-2xl">💗</div>
          )}
          <div>
            <h1 className="text-lg font-bold leading-tight">{profile.name || "Pink Chat"}</h1>
            <div className="flex items-center gap-1.5">
              <span className={`w-1.5 h-1.5 rounded-full ${wsReady ? "bg-emerald-300" : "bg-gray-300"}`} />
              <p className="text-pink-100 text-xs">{wsReady ? "Live" : "Connecting..."}</p>
            </div>
          </div>
        </div>
        <button onClick={() => setShowMyCode((v) => !v)} className="text-xs bg-white/20 hover:bg-white/30 text-white px-3 py-1.5 rounded-full font-mono transition-all">
          🔑 My Code
        </button>
      </div>

      {/* My Code panel */}
      <AnimatePresence>
        {showMyCode && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}
            className="bg-pink-100 border-b border-pink-200 overflow-hidden shrink-0">
            <div className="px-4 py-3 flex items-center justify-between gap-3">
              <div>
                <p className="text-xs text-pink-500 font-semibold mb-0.5">Share this code with friends</p>
                <p className="font-mono text-sm text-gray-700 font-bold">{myId}</p>
              </div>
              <Button size="sm" onClick={copyMyCode} className="bg-pink-500 hover:bg-pink-600 text-white rounded-full text-xs px-4 shrink-0">
                {codeCopied ? "✅ Copied!" : "Copy"}
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Connect bar */}
      {connectedPeers.size === 0 && (
        <div className="bg-white px-4 py-2.5 border-b border-pink-100 flex gap-2 shrink-0">
          <Input value={pairCode} onChange={(e) => setPairCode(e.target.value)} placeholder="Enter friend code to connect..."
            onKeyDown={(e) => e.key === "Enter" && connectToUser()}
            className="rounded-full border-pink-200 focus-visible:ring-pink-300 bg-pink-50 text-sm h-9" />
          <Button onClick={connectToUser} className="bg-gradient-to-r from-pink-500 to-rose-500 text-white rounded-full px-4 h-9 text-sm shrink-0">
            Connect
          </Button>
        </div>
      )}

      {/* Connected peers banner */}
      {connectedPeers.size > 0 && (
        <div className="bg-emerald-50 border-b border-emerald-100 px-4 py-1.5 flex items-center justify-between shrink-0">
          <p className="text-xs text-emerald-600 font-medium">
            🟢 {connectedPeers.size} peer{connectedPeers.size > 1 ? "s" : ""} connected — messages are live
          </p>
          <button onClick={() => connectToUser()} className="text-xs text-pink-500 hover:underline">+ Add</button>
        </div>
      )}

      {/* ── TABS ─────────────────────────────────────────────────── */}
      <div className="flex bg-white border-b border-pink-100 shadow-sm shrink-0">
        {tabs.map((tab) => (
          <button key={tab.id} onClick={() => setActiveTab(tab.id)}
            className={`flex-1 flex flex-col items-center gap-0.5 py-2 text-xs font-semibold transition-all ${
              activeTab === tab.id ? "text-pink-600 border-b-2 border-pink-500 bg-pink-50" : "text-gray-400 hover:text-pink-400"
            }`}>
            <span className="text-base">{tab.icon}</span>
            {tab.label}
          </button>
        ))}
      </div>

      {/* ── CONTENT ──────────────────────────────────────────────── */}
      <div className="flex-1 overflow-y-auto min-h-0">
        <AnimatePresence mode="wait">

          {/* CHATS */}
          {activeTab === "chats" && (
            <motion.div key="chats" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex flex-col h-full">
              <div className="flex-1 p-4 space-y-3 overflow-y-auto min-h-0">
                {messages.map((msg) => (
                  <motion.div key={msg.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.15 }}
                    className={`flex items-end gap-2 ${msg.sender === "me" ? "justify-end" : "justify-start"}`}>
                    {msg.sender === "system" && (
                      <div className="w-full text-center text-xs text-gray-400 py-1">{msg.text}</div>
                    )}
                    {msg.sender === "other" && (
                      <>
                        <div className="w-8 h-8 rounded-full bg-pink-100 flex items-center justify-center text-base shrink-0 shadow-sm">{msg.avatar}</div>
                        <div className="max-w-[72%]">
                          {msg.name && <p className="text-xs text-pink-400 mb-1 ml-1 font-medium">{msg.name}</p>}
                          <div className="bg-white text-gray-800 px-4 py-2.5 rounded-2xl rounded-bl-sm shadow-sm border border-pink-100 text-sm">{msg.text}</div>
                        </div>
                      </>
                    )}
                    {msg.sender === "me" && (
                      <div className="max-w-[72%] flex items-end gap-2">
                        <div className="bg-gradient-to-br from-pink-500 to-rose-500 text-white px-4 py-2.5 rounded-2xl rounded-br-sm shadow-sm text-sm">{msg.text}</div>
                        {profile.picture ? (
                          <img src={profile.picture} alt="me" className="w-7 h-7 rounded-full object-cover border-2 border-pink-200 shrink-0" />
                        ) : (
                          <div className="w-7 h-7 rounded-full bg-pink-200 flex items-center justify-center text-xs shrink-0">🙋</div>
                        )}
                      </div>
                    )}
                  </motion.div>
                ))}
                <div ref={messagesEndRef} />
              </div>
              <div className="p-3 bg-white border-t border-pink-100 shrink-0">
                <div className="flex gap-2">
                  <Input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Type a message... 💗"
                    onKeyDown={(e) => e.key === "Enter" && sendMessage()}
                    className="rounded-full border-pink-200 focus-visible:ring-pink-300 bg-pink-50" />
                  <Button onClick={sendMessage} className="bg-gradient-to-r from-pink-500 to-rose-500 text-white rounded-full w-10 h-10 p-0 shrink-0 shadow-md">
                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="w-4 h-4">
                      <path d="M3.478 2.405a.75.75 0 00-.926.94l2.432 7.905H13.5a.75.75 0 010 1.5H4.984l-2.432 7.905a.75.75 0 00.926.94 60.519 60.519 0 0018.445-8.986.75.75 0 000-1.218A60.517 60.517 0 003.478 2.405z" />
                    </svg>
                  </Button>
                </div>
              </div>
            </motion.div>
          )}

          {/* CONTACTS */}
          {activeTab === "contacts" && (
            <motion.div key="contacts" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="p-4">
              <div className="flex gap-2 mb-4">
                <Input value={newContact} onChange={(e) => setNewContact(e.target.value)} placeholder="Add contact name..."
                  onKeyDown={(e) => e.key === "Enter" && addContact()}
                  className="rounded-full border-pink-200 focus-visible:ring-pink-300 bg-white text-sm" />
                <Button onClick={addContact} className="bg-gradient-to-r from-pink-500 to-rose-500 text-white rounded-full px-4 shadow-md text-sm shrink-0">Add</Button>
              </div>
              <div className="space-y-2">
                {contacts.map((c) => (
                  <motion.div key={c.id} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }}>
                    <Card className="border-pink-100 shadow-sm">
                      <CardContent className="p-3.5 flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-full bg-pink-100 flex items-center justify-center text-xl shadow-sm">{c.avatar}</div>
                          <div>
                            <p className="font-semibold text-gray-800 text-sm">{c.name}</p>
                            <p className={`text-xs ${c.userId ? "text-emerald-500" : c.status === "Online" ? "text-emerald-400" : "text-gray-400"}`}>
                              {c.userId ? "🔗 Connected" : c.status}
                            </p>
                          </div>
                        </div>
                        <div className="flex gap-1.5">
                          <Button onClick={() => { setActiveTab("chats"); setMessages((p) => [...p, { id: Date.now(), text: `Started chat with ${c.name} 💬`, sender: "system" }]); }}
                            size="sm" className="bg-pink-100 text-pink-600 hover:bg-pink-200 rounded-full border-0 h-8 w-8 p-0 text-sm">💬</Button>
                          <Button onClick={() => startCall(c)} size="sm" className="bg-emerald-50 text-emerald-600 hover:bg-emerald-100 rounded-full border-0 h-8 w-8 p-0 text-sm">📞</Button>
                        </div>
                      </CardContent>
                    </Card>
                  </motion.div>
                ))}
              </div>
            </motion.div>
          )}

          {/* GROUPS */}
          {activeTab === "groups" && (
            <motion.div key="groups" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="p-4">
              <div className="flex gap-2 mb-4">
                <Input value={newGroup} onChange={(e) => setNewGroup(e.target.value)} placeholder="Create new group..."
                  onKeyDown={(e) => e.key === "Enter" && addGroup()}
                  className="rounded-full border-pink-200 focus-visible:ring-pink-300 bg-white text-sm" />
                <Button onClick={addGroup} className="bg-gradient-to-r from-pink-500 to-rose-500 text-white rounded-full px-4 shadow-md text-sm shrink-0">Create</Button>
              </div>
              <div className="space-y-2">
                {groups.map((g) => (
                  <motion.div key={g.id} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }}>
                    <Card className="border-pink-100 shadow-sm">
                      <CardContent className="p-3.5">
                        <div className="flex items-center gap-3 mb-2">
                          <div className="w-10 h-10 rounded-full bg-gradient-to-br from-pink-200 to-rose-200 flex items-center justify-center text-xl shadow-sm">👥</div>
                          <div>
                            <p className="font-semibold text-gray-800 text-sm">{g.name}</p>
                            <p className="text-xs text-gray-400">{g.members.length} member{g.members.length !== 1 ? "s" : ""}</p>
                          </div>
                        </div>
                        <div className="bg-pink-50 rounded-xl px-3 py-1.5 text-xs text-gray-500">
                          {g.members.length > 0 ? g.members.join(" · ") : "No members yet 💕"}
                        </div>
                      </CardContent>
                    </Card>
                  </motion.div>
                ))}
              </div>
            </motion.div>
          )}

          {/* STATUS */}
          {activeTab === "status" && (
            <motion.div key="status" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="p-4 space-y-4">
              {/* Post composer */}
              <Card className="border-pink-100 shadow-sm">
                <CardContent className="p-4 space-y-3">
                  <p className="text-xs font-semibold text-pink-500 uppercase tracking-wide">Add to your status</p>

                  {/* Media preview */}
                  {statusDraft ? (
                    <div className="relative rounded-xl overflow-hidden bg-black">
                      {statusDraft.type === "image" ? (
                        <img src={statusDraft.url} className="w-full max-h-52 object-cover" alt="preview" />
                      ) : (
                        <video src={statusDraft.url} controls className="w-full max-h-52" />
                      )}
                      <button onClick={() => setStatusDraft(null)} className="absolute top-2 right-2 bg-black/60 text-white rounded-full w-7 h-7 flex items-center justify-center text-xs hover:bg-black/80">✕</button>
                    </div>
                  ) : (
                    <button onClick={() => statusFileRef.current?.click()}
                      className="w-full border-2 border-dashed border-pink-200 rounded-xl py-8 flex flex-col items-center gap-2 text-pink-400 hover:border-pink-400 hover:bg-pink-50 transition-all">
                      <span className="text-3xl">📷</span>
                      <span className="text-sm font-medium">Tap to add photo or video</span>
                    </button>
                  )}

                  <input ref={statusFileRef} type="file" accept="image/*,video/*" className="hidden"
                    onChange={(e) => { const f = e.target.files?.[0]; if (f) handleStatusFile(f); e.target.value = ""; }} />

                  <Input value={statusCaption} onChange={(e) => setStatusCaption(e.target.value)} placeholder="Write a caption... 💕"
                    className="border-pink-200 focus-visible:ring-pink-300 bg-pink-50/50 text-sm" />

                  <Button onClick={postStatus} disabled={!statusDraft}
                    className="w-full bg-gradient-to-r from-pink-500 to-rose-500 hover:from-pink-600 hover:to-rose-600 text-white rounded-full shadow-md disabled:opacity-50">
                    Share Status 📸
                  </Button>
                </CardContent>
              </Card>

              {/* Feed */}
              {statusPosts.length === 0 ? (
                <div className="text-center py-12 text-gray-400">
                  <p className="text-4xl mb-3">🌸</p>
                  <p className="text-sm">No status posts yet.</p>
                  <p className="text-xs mt-1">Share a photo or video above!</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {statusPosts.map((post) => (
                    <motion.div key={post.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
                      <Card className="border-pink-100 shadow-sm overflow-hidden">
                        {/* Header */}
                        <div className="flex items-center gap-3 px-4 pt-3 pb-2">
                          <div className="w-9 h-9 rounded-full bg-gradient-to-br from-pink-200 to-rose-200 flex items-center justify-center text-base shadow-sm overflow-hidden shrink-0">
                            {post.authorPic ? <img src={post.authorPic} className="w-full h-full object-cover" alt="" /> : "🌸"}
                          </div>
                          <div className="min-w-0">
                            <p className="font-semibold text-gray-800 text-sm truncate">{post.mine ? "You" : post.authorName}</p>
                            <p className="text-xs text-gray-400">{new Date(post.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</p>
                          </div>
                          {post.mine && <span className="ml-auto text-xs text-pink-400 shrink-0">Your status</span>}
                        </div>
                        {/* Media */}
                        <div className="bg-black">
                          {post.mediaType === "image" ? (
                            <img src={post.mediaUrl} className="w-full max-h-72 object-cover" alt={post.caption} />
                          ) : post.mediaUrl ? (
                            <video src={post.mediaUrl} controls className="w-full max-h-72" />
                          ) : (
                            <div className="w-full h-40 flex items-center justify-center text-gray-500 text-sm">🎬 Video (from another device)</div>
                          )}
                        </div>
                        {/* Caption */}
                        {post.caption && (
                          <div className="px-4 py-2.5">
                            <p className="text-sm text-gray-700">{post.caption}</p>
                          </div>
                        )}
                      </Card>
                    </motion.div>
                  ))}
                </div>
              )}
            </motion.div>
          )}

          {/* PROFILE */}
          {activeTab === "profile" && (
            <motion.div key="profile" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="p-5 space-y-5">
              <div className="flex flex-col items-center gap-3 pt-2">
                <div className={`relative w-24 h-24 rounded-full cursor-pointer group transition-all ${dragOver ? "ring-4 ring-pink-400 ring-offset-2" : ""}`}
                  onClick={() => profileFileRef.current?.click()}
                  onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={(e) => { e.preventDefault(); setDragOver(false); const f = e.dataTransfer.files?.[0]; if (f) handleProfileFile(f); }}>
                  {profileDraft.picture ? (
                    <>
                      <img src={profileDraft.picture} alt="Profile" className="w-24 h-24 rounded-full object-cover border-4 border-pink-200 shadow-lg" />
                      <div className="absolute inset-0 rounded-full bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                        <span className="text-white text-xs font-semibold">Change</span>
                      </div>
                    </>
                  ) : (
                    <div className="w-24 h-24 rounded-full bg-gradient-to-br from-pink-100 to-rose-100 border-4 border-pink-200 shadow-lg flex flex-col items-center justify-center gap-1 group-hover:from-pink-200 transition-all">
                      <svg xmlns="http://www.w3.org/2000/svg" className="w-7 h-7 text-pink-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 16v-8m0 0l-3 3m3-3l3 3M4 16v1a2 2 0 002 2h12a2 2 0 002-2v-1" />
                      </svg>
                      <span className="text-pink-400 text-xs">Upload</span>
                    </div>
                  )}
                </div>
                <input ref={profileFileRef} type="file" accept="image/*" className="hidden"
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) handleProfileFile(f); }} />
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" onClick={() => profileFileRef.current?.click()} className="rounded-full border-pink-200 text-pink-600 hover:bg-pink-50 text-xs px-4">📁 Choose photo</Button>
                  {profileDraft.picture && (
                    <Button variant="outline" size="sm" onClick={() => setProfileDraft((p) => ({ ...p, picture: null }))} className="rounded-full border-rose-200 text-rose-400 hover:bg-rose-50 text-xs px-4">Remove</Button>
                  )}
                </div>
                <p className="text-xs text-gray-400">Tap or drag & drop an image</p>
              </div>

              <Card className="border-pink-100 shadow-sm">
                <CardContent className="p-4 space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-pink-500 mb-1.5 uppercase tracking-wide">Display Name</label>
                    <Input value={profileDraft.name} onChange={(e) => setProfileDraft((p) => ({ ...p, name: e.target.value }))} placeholder="Your name..." className="border-pink-200 focus-visible:ring-pink-300 bg-pink-50/50" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-pink-500 mb-1.5 uppercase tracking-wide">Username</label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm">@</span>
                      <Input value={profileDraft.username} onChange={(e) => setProfileDraft((p) => ({ ...p, username: e.target.value.replace(/\s/g, "") }))} placeholder="username" className="border-pink-200 focus-visible:ring-pink-300 bg-pink-50/50 pl-7" />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-pink-500 mb-1.5 uppercase tracking-wide">Bio</label>
                    <textarea value={profileDraft.bio} onChange={(e) => setProfileDraft((p) => ({ ...p, bio: e.target.value }))} placeholder="Tell your friends about yourself... 💕" rows={3} maxLength={120}
                      className="w-full rounded-md border border-pink-200 bg-pink-50/50 px-3 py-2 text-sm placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-pink-300 resize-none" />
                    <p className="text-right text-xs text-gray-400 mt-1">{profileDraft.bio.length}/120</p>
                  </div>
                </CardContent>
              </Card>

              <Button onClick={saveProfile} className="w-full bg-gradient-to-r from-pink-500 to-rose-500 hover:from-pink-600 hover:to-rose-600 text-white rounded-full py-3 shadow-md font-semibold">
                <AnimatePresence mode="wait">
                  {saved ? (
                    <motion.span key="saved" initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}>✅ Saved!</motion.span>
                  ) : (
                    <motion.span key="save" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>Save Profile 💗</motion.span>
                  )}
                </AnimatePresence>
              </Button>

              {(profile.name || profile.picture) && (
                <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
                  <Card className="border-pink-100 bg-gradient-to-br from-pink-50 to-rose-50 shadow-sm">
                    <CardContent className="p-4 flex items-center gap-4">
                      {profile.picture ? (
                        <img src={profile.picture} alt="profile" className="w-14 h-14 rounded-full object-cover border-2 border-pink-200 shadow" />
                      ) : (
                        <div className="w-14 h-14 rounded-full bg-pink-200 flex items-center justify-center text-2xl shadow">🌸</div>
                      )}
                      <div className="min-w-0">
                        <p className="font-bold text-gray-800 truncate">{profile.name}</p>
                        {profile.username && <p className="text-xs text-pink-400">@{profile.username}</p>}
                        {profile.bio && <p className="text-xs text-gray-500 mt-0.5 line-clamp-2">{profile.bio}</p>}
                      </div>
                    </CardContent>
                  </Card>
                </motion.div>
              )}
            </motion.div>
          )}

        </AnimatePresence>
      </div>
    </div>
  );
}
