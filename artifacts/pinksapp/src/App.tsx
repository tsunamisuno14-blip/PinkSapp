import { useState, useRef, useEffect } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { motion, AnimatePresence } from "framer-motion";

type Tab = "chats" | "contacts" | "groups";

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
  const [callStatus, setCallStatus] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const sendMessage = () => {
    if (!input.trim()) return;
    setMessages((prev) => [
      ...prev,
      { id: Date.now(), text: input, sender: "me" },
    ]);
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

  const addContact = () => {
    if (!newContact.trim()) return;
    setContacts((prev) => [
      ...prev,
      { id: Date.now(), name: newContact, avatar: "✨", status: "Online" },
    ]);
    setNewContact("");
  };

  const addGroup = () => {
    if (!newGroup.trim()) return;
    setGroups((prev) => [
      ...prev,
      { id: Date.now(), name: newGroup, members: [] },
    ]);
    setNewGroup("");
  };

  const startCall = (name: string) => {
    setCallStatus(`Calling ${name}... 📞`);
    setTimeout(() => setCallStatus(`In call with ${name} 💬`), 1500);
    setTimeout(() => setCallStatus(null), 5000);
  };

  const tabs: { id: Tab; label: string; icon: string }[] = [
    { id: "chats", label: "Chats", icon: "💬" },
    { id: "contacts", label: "Contacts", icon: "👥" },
    { id: "groups", label: "Groups", icon: "💕" },
  ];

  return (
    <div className="h-screen flex flex-col bg-pink-50 max-w-md mx-auto relative shadow-2xl overflow-hidden">
      {/* Header */}
      <div className="bg-gradient-to-r from-pink-500 to-rose-400 text-white px-5 py-4 flex items-center gap-3 shadow-md">
        <div className="text-3xl">💗</div>
        <div>
          <h1 className="text-xl font-bold tracking-tight">Pink Chat</h1>
          <p className="text-pink-100 text-xs">Stay connected with love 💕</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex bg-white border-b border-pink-100 shadow-sm">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`flex-1 flex flex-col items-center gap-0.5 py-3 text-xs font-semibold transition-all ${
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

      {/* Call Status Banner */}
      <AnimatePresence>
        {callStatus && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="bg-emerald-600 text-white text-center py-2 text-sm font-medium"
          >
            {callStatus}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Content */}
      <div className="flex-1 overflow-y-auto">
        <AnimatePresence mode="wait">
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
                      <div className="w-full text-center text-xs text-gray-400 py-1">
                        {msg.text}
                      </div>
                    )}
                    {msg.sender === "other" && (
                      <>
                        <div className="w-8 h-8 rounded-full bg-pink-100 flex items-center justify-center text-lg shrink-0 shadow-sm">
                          {msg.avatar}
                        </div>
                        <div className="max-w-[70%]">
                          {msg.name && (
                            <p className="text-xs text-pink-400 mb-1 ml-1 font-medium">{msg.name}</p>
                          )}
                          <div className="bg-white text-gray-800 px-4 py-2.5 rounded-2xl rounded-bl-sm shadow-sm border border-pink-100 text-sm">
                            {msg.text}
                          </div>
                        </div>
                      </>
                    )}
                    {msg.sender === "me" && (
                      <div className="max-w-[70%]">
                        <div className="bg-gradient-to-br from-pink-500 to-rose-500 text-white px-4 py-2.5 rounded-2xl rounded-br-sm shadow-sm text-sm">
                          {msg.text}
                        </div>
                      </div>
                    )}
                  </motion.div>
                ))}
                <div ref={messagesEndRef} />
              </div>

              {/* Input */}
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
                  <motion.div
                    key={c.id}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                  >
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
                  <motion.div
                    key={g.id}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                  >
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
                          {g.members.length > 0
                            ? g.members.join(" · ")
                            : "No members yet — invite your friends! 💕"}
                        </div>
                      </CardContent>
                    </Card>
                  </motion.div>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
