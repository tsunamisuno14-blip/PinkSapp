import { useState, useRef, useEffect } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { motion, AnimatePresence } from "framer-motion";

// NOTE: This is a FRONTEND SIMULATION of a chat/call app.
// Real connections to other people's computers require a secure backend + user consent + WebRTC signaling server.

type Tab = "chats" | "contacts" | "groups" | "profile";
type CallState = "calling" | "in-call" | null;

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

interface ConnectedUser {
  id: string;
  name: string;
}

const flowerImages = [
  "https://images.unsplash.com/photo-1501004318641-b39e6451bec6?w=600&q=80",
  "https://images.unsplash.com/photo-1468327768560-75b778cbb551?w=600&q=80",
  "https://images.unsplash.com/photo-1502082553048-f009c37129b9?w=600&q=80",
  "https://images.unsplash.com/photo-1469474968028-56623f02e42e?w=600&q=80",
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

  // Friend code pairing
  const [myId] = useState("user_" + Math.floor(Math.random() * 10000));
  const [pairCode, setPairCode] = useState("");
  const [connectedUser, setConnectedUser] = useState<ConnectedUser | null>(null);
  const [showMyCode, setShowMyCode] = useState(false);
  const [codeCopied, setCodeCopied] = useState(false);

  // Call state
  const [callState, setCallState] = useState<CallState>(null);
  const [callImage, setCallImage] = useState<string | null>(null);
  const [callingName, setCallingName] = useState("");

  // Profile
  const [profile, setProfile] = useState<Profile>({ name: "", bio: "", username: "", picture: null });
  const [profileDraft, setProfileDraft] = useState<Profile>({ name: "", bio: "", username: "", picture: null });
  const [saved, setSaved] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  useEffect(() => {
    if (activeTab === "profile") {
      setProfileDraft(profile);
      setSaved(false);
    }
  }, [activeTab]);

  // --- PAIRING ---
  const connectToUser = () => {
    if (!pairCode.trim()) return;
    const fakeUser: ConnectedUser = { id: pairCode, name: "Friend " + pairCode };
    setConnectedUser(fakeUser);
    setContacts((prev) => {
      if (prev.find((c) => c.name === fakeUser.name)) return prev;
      return [...prev, { id: Date.now(), name: fakeUser.name, avatar: "🤝", status: "Online" }];
    });
    setMessages((prev) => [
      ...prev,
      { id: Date.now(), text: `Connected with Friend ${pairCode}! Say hi 👋`, sender: "system" },
    ]);
    setPairCode("");
  };

  const copyMyCode = () => {
    navigator.clipboard.writeText(myId).catch(() => {});
    setCodeCopied(true);
    setTimeout(() => setCodeCopied(false), 2000);
  };

  // --- CHAT ---
  const sendMessage = () => {
    if (!input.trim()) return;
    setMessages((prev) => [...prev, { id: Date.now(), text: input, sender: "me" }]);
    setInput("");

    setTimeout(() => {
      const replies = [
        "That's so cute! 💗",
        "Totally agree! 🌸",
        "Love that for you! 💕",
        "OMG yes!! 😍",
        "You're the best! 💖",
      ];
      const reply = replies[Math.floor(Math.random() * replies.length)];
      setMessages((prev) => [
        ...prev,
        { id: Date.now(), text: reply, sender: "other", name: "Ava", avatar: "💗" },
      ]);
    }, 1200);
  };

  // --- CALL ---
  const startCall = (name: string) => {
    setCallingName(name);
    setCallState("calling");
    setCallImage(flowerImages[Math.floor(Math.random() * flowerImages.length)]);
    setTimeout(() => setCallState("in-call"), 1500);
    setTimeout(() => endCall(), 8000);
  };

  const endCall = () => {
    setCallState(null);
    setCallImage(null);
    setCallingName("");
  };

  // --- CONTACTS ---
  const addContact = () => {
    if (!newContact.trim()) return;
    setContacts((prev) => [...prev, { id: Date.now(), name: newContact, avatar: "✨", status: "Online" }]);
    setNewContact("");
  };

  // --- GROUPS ---
  const addGroup = () => {
    if (!newGroup.trim()) return;
    setGroups((prev) => [...prev, { id: Date.now(), name: newGroup, members: [] }]);
    setNewGroup("");
  };

  // --- PROFILE PHOTO ---
  const handleImageFile = (file: File) => {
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

  const tabs: { id: Tab; label: string; icon: string }[] = [
    { id: "chats", label: "Chats", icon: "💬" },
    { id: "contacts", label: "Contacts", icon: "👥" },
    { id: "groups", label: "Groups", icon: "💕" },
    { id: "profile", label: "Profile", icon: "🌸" },
  ];

  return (
    <div className="h-screen flex flex-col bg-pink-50 max-w-md mx-auto relative shadow-2xl overflow-hidden">

      {/* FULL-SCREEN CALL OVERLAY */}
      <AnimatePresence>
        {callState && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black flex flex-col items-center justify-center gap-6 text-white"
          >
            {/* Caller name */}
            <motion.div
              initial={{ y: -20, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              className="text-center"
            >
              <p className="text-pink-300 text-sm mb-1 tracking-widest uppercase">
                {callState === "calling" ? "Calling..." : "In Call"}
              </p>
              <p className="text-3xl font-bold">{callingName}</p>
            </motion.div>

            {/* Flower image */}
            {callImage && (
              <motion.img
                src={callImage}
                alt="call background"
                initial={{ scale: 0.85, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ duration: 0.4 }}
                className="w-56 h-56 rounded-full object-cover border-4 border-pink-400 shadow-2xl"
              />
            )}

            {/* Pulsing ring when calling */}
            {callState === "calling" && (
              <motion.div
                animate={{ scale: [1, 1.15, 1], opacity: [0.6, 0.2, 0.6] }}
                transition={{ repeat: Infinity, duration: 1.5 }}
                className="absolute w-64 h-64 rounded-full border-4 border-pink-400"
              />
            )}

            {/* Status */}
            <p className="text-pink-200 text-sm">
              {callState === "calling" ? "📞 Ringing..." : "💬 Connected"}
            </p>

            {/* End Call */}
            <Button
              onClick={endCall}
              className="bg-red-500 hover:bg-red-600 text-white rounded-full px-8 py-3 text-base font-semibold shadow-lg mt-2"
            >
              End Call 📵
            </Button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* HEADER */}
      <div className="bg-gradient-to-r from-pink-500 to-rose-400 text-white px-5 py-4 flex items-center justify-between shadow-md">
        <div className="flex items-center gap-3">
          {profile.picture ? (
            <img src={profile.picture} alt="profile" className="w-10 h-10 rounded-full object-cover border-2 border-white/60 shadow" />
          ) : (
            <div className="text-3xl">💗</div>
          )}
          <div>
            <h1 className="text-xl font-bold tracking-tight">
              {profile.name || "Pink Chat"}
            </h1>
            <p className="text-pink-100 text-xs">
              {profile.bio || "Stay connected with love 💕"}
            </p>
          </div>
        </div>
        {/* My code badge */}
        <button
          onClick={() => setShowMyCode((v) => !v)}
          className="text-xs bg-white/20 hover:bg-white/30 text-white px-3 py-1.5 rounded-full font-mono transition-all"
          title="Your friend code"
        >
          🔑 My Code
        </button>
      </div>

      {/* MY CODE DROPDOWN */}
      <AnimatePresence>
        {showMyCode && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="bg-pink-100 border-b border-pink-200 overflow-hidden"
          >
            <div className="px-4 py-3 flex items-center justify-between gap-3">
              <div>
                <p className="text-xs text-pink-500 font-semibold mb-0.5">Your Friend Code</p>
                <p className="font-mono text-sm text-gray-700 font-bold">{myId}</p>
              </div>
              <Button
                size="sm"
                onClick={copyMyCode}
                className="bg-pink-500 hover:bg-pink-600 text-white rounded-full text-xs px-4"
              >
                {codeCopied ? "✅ Copied!" : "Copy"}
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* CONNECT BAR */}
      <AnimatePresence>
        {!connectedUser && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="bg-white px-4 py-3 border-b border-pink-100 flex gap-2"
          >
            <Input
              value={pairCode}
              onChange={(e) => setPairCode(e.target.value)}
              placeholder="Enter friend code to connect..."
              onKeyDown={(e) => e.key === "Enter" && connectToUser()}
              className="rounded-full border-pink-200 focus-visible:ring-pink-300 bg-pink-50 text-sm"
            />
            <Button
              onClick={connectToUser}
              className="bg-gradient-to-r from-pink-500 to-rose-500 text-white rounded-full px-5 shadow-sm text-sm shrink-0"
            >
              Connect
            </Button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* CONNECTED BANNER */}
      <AnimatePresence>
        {connectedUser && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="bg-emerald-50 border-b border-emerald-100 px-4 py-2 flex items-center justify-between"
          >
            <p className="text-xs text-emerald-600 font-medium">
              🟢 Connected with <span className="font-bold">{connectedUser.name}</span>
            </p>
            <button
              onClick={() => setConnectedUser(null)}
              className="text-xs text-gray-400 hover:text-red-400 transition-colors"
            >
              Disconnect
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* TABS */}
      <div className="flex bg-white border-b border-pink-100 shadow-sm">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`flex-1 flex flex-col items-center gap-0.5 py-2.5 text-xs font-semibold transition-all ${
              activeTab === tab.id
                ? "text-pink-600 border-b-2 border-pink-500 bg-pink-50"
                : "text-gray-400 hover:text-pink-400"
            }`}
          >
            <span className="text-lg">{tab.icon}</span>
            {tab.label}
          </button>
        ))}
      </div>

      {/* CONTENT */}
      <div className="flex-1 overflow-y-auto">
        <AnimatePresence mode="wait">

          {/* CHATS */}
          {activeTab === "chats" && (
            <motion.div
              key="chats"
              initial={{ opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 10 }}
              className="flex flex-col h-full"
            >
              <div className="flex-1 p-4 space-y-3 overflow-y-auto">
                {messages.map((msg) => (
                  <motion.div
                    key={msg.id}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.2 }}
                    className={`flex items-end gap-2 ${
                      msg.sender === "me" ? "justify-end" : "justify-start"
                    }`}
                  >
                    {msg.sender === "system" && (
                      <div className="w-full text-center text-xs text-gray-400 py-1">{msg.text}</div>
                    )}
                    {msg.sender === "other" && (
                      <>
                        <div className="w-8 h-8 rounded-full bg-pink-100 flex items-center justify-center text-lg shrink-0 shadow-sm">
                          {msg.avatar}
                        </div>
                        <div className="max-w-[70%]">
                          {msg.name && <p className="text-xs text-pink-400 mb-1 ml-1 font-medium">{msg.name}</p>}
                          <div className="bg-white text-gray-800 px-4 py-2.5 rounded-2xl rounded-bl-sm shadow-sm border border-pink-100 text-sm">
                            {msg.text}
                          </div>
                        </div>
                      </>
                    )}
                    {msg.sender === "me" && (
                      <div className="max-w-[70%] flex items-end gap-2">
                        <div className="bg-gradient-to-br from-pink-500 to-rose-500 text-white px-4 py-2.5 rounded-2xl rounded-br-sm shadow-sm text-sm">
                          {msg.text}
                        </div>
                        {profile.picture ? (
                          <img src={profile.picture} alt="me" className="w-8 h-8 rounded-full object-cover border-2 border-pink-200 shrink-0" />
                        ) : (
                          <div className="w-8 h-8 rounded-full bg-pink-200 flex items-center justify-center text-sm shrink-0">🙋</div>
                        )}
                      </div>
                    )}
                  </motion.div>
                ))}
                <div ref={messagesEndRef} />
              </div>

              <div className="p-4 bg-white border-t border-pink-100">
                <div className="flex gap-2">
                  <Input
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    placeholder="Type a message... 💗"
                    onKeyDown={(e) => e.key === "Enter" && sendMessage()}
                    className="rounded-full border-pink-200 focus-visible:ring-pink-300 bg-pink-50"
                  />
                  <Button
                    onClick={sendMessage}
                    className="bg-gradient-to-r from-pink-500 to-rose-500 hover:from-pink-600 hover:to-rose-600 text-white rounded-full w-11 h-11 p-0 shrink-0 shadow-md"
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="w-5 h-5">
                      <path d="M3.478 2.405a.75.75 0 00-.926.94l2.432 7.905H13.5a.75.75 0 010 1.5H4.984l-2.432 7.905a.75.75 0 00.926.94 60.519 60.519 0 0018.445-8.986.75.75 0 000-1.218A60.517 60.517 0 003.478 2.405z" />
                    </svg>
                  </Button>
                </div>
              </div>
            </motion.div>
          )}

          {/* CONTACTS */}
          {activeTab === "contacts" && (
            <motion.div
              key="contacts"
              initial={{ opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 10 }}
              className="p-4"
            >
              <div className="flex gap-2 mb-5">
                <Input
                  value={newContact}
                  onChange={(e) => setNewContact(e.target.value)}
                  placeholder="Add new contact..."
                  onKeyDown={(e) => e.key === "Enter" && addContact()}
                  className="rounded-full border-pink-200 focus-visible:ring-pink-300 bg-white"
                />
                <Button
                  onClick={addContact}
                  className="bg-gradient-to-r from-pink-500 to-rose-500 hover:from-pink-600 hover:to-rose-600 text-white rounded-full px-5 shadow-md"
                >
                  Add
                </Button>
              </div>
              <div className="space-y-3">
                {contacts.map((c) => (
                  <motion.div key={c.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
                    <Card className="border-pink-100 shadow-sm hover:shadow-md transition-shadow">
                      <CardContent className="p-4 flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          <div className="w-11 h-11 rounded-full bg-pink-100 flex items-center justify-center text-xl shadow-sm">
                            {c.avatar}
                          </div>
                          <div>
                            <p className="font-semibold text-gray-800">{c.name}</p>
                            <p className={`text-xs ${c.status === "Online" ? "text-emerald-500" : "text-gray-400"}`}>
                              {c.status}
                            </p>
                          </div>
                        </div>
                        <div className="flex gap-2">
                          <Button
                            onClick={() => {
                              setActiveTab("chats");
                              setMessages((prev) => [
                                ...prev,
                                { id: Date.now(), text: `Started chat with ${c.name} 💬`, sender: "system" },
                              ]);
                            }}
                            size="sm"
                            className="bg-pink-100 text-pink-600 hover:bg-pink-200 rounded-full border-0 h-9 w-9 p-0"
                          >
                            💬
                          </Button>
                          <Button
                            onClick={() => startCall(c.name)}
                            size="sm"
                            className="bg-emerald-50 text-emerald-600 hover:bg-emerald-100 rounded-full border-0 h-9 w-9 p-0"
                          >
                            📞
                          </Button>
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
            <motion.div
              key="groups"
              initial={{ opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 10 }}
              className="p-4"
            >
              <div className="flex gap-2 mb-5">
                <Input
                  value={newGroup}
                  onChange={(e) => setNewGroup(e.target.value)}
                  placeholder="Create new group..."
                  onKeyDown={(e) => e.key === "Enter" && addGroup()}
                  className="rounded-full border-pink-200 focus-visible:ring-pink-300 bg-white"
                />
                <Button
                  onClick={addGroup}
                  className="bg-gradient-to-r from-pink-500 to-rose-500 hover:from-pink-600 hover:to-rose-600 text-white rounded-full px-4 shadow-md"
                >
                  Create
                </Button>
              </div>
              <div className="space-y-3">
                {groups.map((g) => (
                  <motion.div key={g.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
                    <Card className="border-pink-100 shadow-sm hover:shadow-md transition-shadow">
                      <CardContent className="p-4">
                        <div className="flex items-center gap-3 mb-2">
                          <div className="w-11 h-11 rounded-full bg-gradient-to-br from-pink-200 to-rose-200 flex items-center justify-center text-xl shadow-sm">
                            👥
                          </div>
                          <div>
                            <p className="font-semibold text-gray-800">{g.name}</p>
                            <p className="text-xs text-gray-400">{g.members.length} member{g.members.length !== 1 ? "s" : ""}</p>
                          </div>
                        </div>
                        <div className="bg-pink-50 rounded-xl px-3 py-2 text-xs text-gray-500">
                          {g.members.length > 0 ? g.members.join(" · ") : "No members yet — invite your friends! 💕"}
                        </div>
                      </CardContent>
                    </Card>
                  </motion.div>
                ))}
              </div>
            </motion.div>
          )}

          {/* PROFILE */}
          {activeTab === "profile" && (
            <motion.div
              key="profile"
              initial={{ opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 10 }}
              className="p-5 space-y-5"
            >
              {/* Avatar Upload */}
              <div className="flex flex-col items-center gap-3 pt-2">
                <div
                  className={`relative w-28 h-28 rounded-full cursor-pointer group transition-all ${
                    dragOver ? "ring-4 ring-pink-400 ring-offset-2" : ""
                  }`}
                  onClick={() => fileInputRef.current?.click()}
                  onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOver(false);
                    const file = e.dataTransfer.files?.[0];
                    if (file) handleImageFile(file);
                  }}
                >
                  {profileDraft.picture ? (
                    <>
                      <img
                        src={profileDraft.picture}
                        alt="Profile"
                        className="w-28 h-28 rounded-full object-cover border-4 border-pink-200 shadow-lg"
                      />
                      <div className="absolute inset-0 rounded-full bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                        <span className="text-white text-xs font-semibold">Change</span>
                      </div>
                    </>
                  ) : (
                    <div className="w-28 h-28 rounded-full bg-gradient-to-br from-pink-100 to-rose-100 border-4 border-pink-200 shadow-lg flex flex-col items-center justify-center gap-1 group-hover:from-pink-200 group-hover:to-rose-200 transition-all">
                      <svg xmlns="http://www.w3.org/2000/svg" className="w-8 h-8 text-pink-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 16v-8m0 0l-3 3m3-3l3 3M4 16v1a2 2 0 002 2h12a2 2 0 002-2v-1" />
                      </svg>
                      <span className="text-pink-400 text-xs font-medium">Upload</span>
                    </div>
                  )}
                </div>

                <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleImageFile(f); }} />

                <div className="flex gap-2">
                  <Button variant="outline" size="sm" onClick={() => fileInputRef.current?.click()} className="rounded-full border-pink-200 text-pink-600 hover:bg-pink-50 text-xs px-4">
                    📁 Choose photo
                  </Button>
                  {profileDraft.picture && (
                    <Button variant="outline" size="sm" onClick={() => setProfileDraft((p) => ({ ...p, picture: null }))} className="rounded-full border-rose-200 text-rose-400 hover:bg-rose-50 text-xs px-4">
                      Remove
                    </Button>
                  )}
                </div>
                <p className="text-xs text-gray-400">Tap the circle or drag & drop an image</p>
              </div>

              {/* Form */}
              <Card className="border-pink-100 shadow-sm">
                <CardContent className="p-4 space-y-4">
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
                    <textarea value={profileDraft.bio} onChange={(e) => setProfileDraft((p) => ({ ...p, bio: e.target.value }))} placeholder="Tell your friends about yourself... 💕" rows={3} maxLength={120} className="w-full rounded-md border border-pink-200 bg-pink-50/50 px-3 py-2 text-sm placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-pink-300 resize-none" />
                    <p className="text-right text-xs text-gray-400 mt-1">{profileDraft.bio.length}/120</p>
                  </div>
                </CardContent>
              </Card>

              {/* Save */}
              <Button onClick={saveProfile} className="w-full bg-gradient-to-r from-pink-500 to-rose-500 hover:from-pink-600 hover:to-rose-600 text-white rounded-full py-3 shadow-md font-semibold text-base">
                <AnimatePresence mode="wait">
                  {saved ? (
                    <motion.span key="saved" initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}>✅ Saved!</motion.span>
                  ) : (
                    <motion.span key="save" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>Save Profile 💗</motion.span>
                  )}
                </AnimatePresence>
              </Button>

              {/* Saved preview */}
              {(profile.name || profile.picture) && (
                <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
                  <p className="text-xs text-gray-400 text-center mb-2">Your current profile</p>
                  <Card className="border-pink-100 shadow-sm bg-gradient-to-br from-pink-50 to-rose-50">
                    <CardContent className="p-4 flex items-center gap-4">
                      {profile.picture ? (
                        <img src={profile.picture} alt="profile" className="w-14 h-14 rounded-full object-cover border-2 border-pink-200 shadow" />
                      ) : (
                        <div className="w-14 h-14 rounded-full bg-pink-200 flex items-center justify-center text-2xl shadow">🌸</div>
                      )}
                      <div className="min-w-0">
                        <p className="font-bold text-gray-800 truncate">{profile.name || "No name set"}</p>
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
