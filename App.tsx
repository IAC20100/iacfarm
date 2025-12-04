
import React, { useState, useEffect, useRef } from 'react';
import { Message, MessageRole, Attachment, UserLocation, WeatherInfo, ViewMode } from './types';
import { sendMessageToGemini, generateSpeechFromText } from './services/geminiService';
import { fetchLocalWeather } from './services/weatherService';
import { playRawAudio } from './utils/audioUtils';

// Components
import Sidebar from './components/Sidebar';
import ChatMessage from './components/ChatMessage';
import InputArea from './components/InputArea';
import CropPlanner from './components/CropPlanner';
import CameraGrid from './components/CameraGrid';
import AutomationControl from './components/AutomationControl';
import FarmDashboard from './components/FarmDashboard';
import LoginScreen from './components/LoginScreen';
import EmaterChannel from './components/EmaterChannel';
import SystemPresentation from './components/SystemPresentation';
import Settings from './components/Settings';

import { Menu, Square, Bot, Camera } from 'lucide-react';

const INITIAL_MESSAGE: Message = {
  id: 'init-1',
  role: MessageRole.ASSISTANT,
  content: `Olá! Sou o Assistente Virtual AgroBrasil. Posso ajudar com diagnósticos de pragas, planejamento de safra ou dúvidas técnicas. Envie uma foto ou faça uma pergunta!`,
  timestamp: new Date()
};

const App: React.FC = () => {
  // --- Auth & Navigation State ---
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [view, setView] = useState<ViewMode>('chat');
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  
  // --- Global Data State ---
  const [userLocation, setUserLocation] = useState<UserLocation | null>(null);
  const [weatherInfo, setWeatherInfo] = useState<WeatherInfo | null>(null);
  
  // --- Chat State ---
  const [messages, setMessages] = useState<Message[]>([INITIAL_MESSAGE]);
  const [isLoading, setIsLoading] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // --- Audio State ---
  const [audioStopper, setAudioStopper] = useState<(() => void) | null>(null);
  const [playingMessageId, setPlayingMessageId] = useState<string | null>(null);

  // Scroll to bottom of chat
  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    if (view === 'chat') {
      scrollToBottom();
    }
  }, [messages, view]);

  // Fetch Location & Weather on Mount
  useEffect(() => {
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        async (position) => {
          const loc = {
            lat: position.coords.latitude,
            lng: position.coords.longitude
          };
          setUserLocation(loc);
          
          // Fetch Weather
          const weather = await fetchLocalWeather(loc);
          setWeatherInfo(weather);
        },
        (error) => console.warn("Erro ao obter localização:", error)
      );
    }
  }, []);

  // --- Audio Logic ---
  const stopAudio = () => {
    if (audioStopper) {
      audioStopper();
      setAudioStopper(null);
      setPlayingMessageId(null);
    }
  };

  const handleToggleAudio = async (messageId: string) => {
    if (playingMessageId === messageId) {
      stopAudio();
      return;
    }
    stopAudio();

    const msg = messages.find(m => m.id === messageId);
    if (!msg) return;

    if (msg.audioBase64) {
      setPlayingMessageId(messageId);
      const stopFn = await playRawAudio(msg.audioBase64, () => {
        setAudioStopper(null);
        setPlayingMessageId(null);
      });
      setAudioStopper(() => stopFn);
      return;
    }

    // Generate Audio
    setMessages(prev => prev.map(m => m.id === messageId ? { ...m, isAudioLoading: true } : m));

    try {
      const audioBase64 = await generateSpeechFromText(msg.content);
      setMessages(prev => prev.map(m => m.id === messageId ? { ...m, isAudioLoading: false, audioBase64: audioBase64 || undefined } : m));

      if (audioBase64) {
        setPlayingMessageId(messageId);
        const stopFn = await playRawAudio(audioBase64, () => {
          setAudioStopper(null);
          setPlayingMessageId(null);
        });
        setAudioStopper(() => stopFn);
      }
    } catch (error) {
      console.error("Failed to generate audio:", error);
      setMessages(prev => prev.map(m => m.id === messageId ? { ...m, isAudioLoading: false } : m));
    }
  };

  // --- Chat Logic ---
  const handleSendMessage = async (text: string, attachment?: Attachment) => {
    stopAudio();

    const newMessage: Message = {
      id: Date.now().toString(),
      role: MessageRole.USER,
      content: text,
      attachment,
      timestamp: new Date()
    };

    setMessages(prev => [...prev, newMessage]);
    setIsLoading(true);

    const thinkingId = 'thinking-' + Date.now();
    setMessages(prev => [...prev, {
      id: thinkingId,
      role: MessageRole.ASSISTANT,
      content: '',
      timestamp: new Date(),
      isThinking: true
    }]);

    try {
      const responseText = await sendMessageToGemini(
        messages, 
        text, 
        attachment ? { base64: attachment.base64, mimeType: attachment.mimeType } : undefined,
        userLocation
      );

      setMessages(prev => {
        const filtered = prev.filter(msg => msg.id !== thinkingId);
        return [...filtered, {
          id: Date.now().toString(),
          role: MessageRole.ASSISTANT,
          content: responseText,
          timestamp: new Date()
        }];
      });
    } catch (error) {
      console.error(error);
       setMessages(prev => prev.filter(msg => msg.id !== thinkingId));
       setMessages(prev => [...prev, {
         id: Date.now().toString(),
         role: MessageRole.ASSISTANT,
         content: "Desculpe, ocorreu um erro ao processar sua solicitação. Verifique sua conexão.",
         timestamp: new Date()
       }]);
    } finally {
      setIsLoading(false);
    }
  };

  const getHeaderTitle = () => {
    switch (view) {
      case 'chat': return 'IA & Fitossanidade';
      case 'planner': return 'Planejamento';
      case 'cameras': return 'Segurança';
      case 'automations': return 'Acionamentos';
      case 'dashboard': return 'Minha Fazenda';
      case 'emater': return 'Canal EMATER';
      case 'presentation': return 'Relatório Executivo';
      case 'settings': return 'Configurações';
      default: return 'AgroBrasil';
    }
  };

  if (!isAuthenticated) {
    return <LoginScreen onLogin={() => setIsAuthenticated(true)} />;
  }

  return (
    <div className="flex h-screen w-full relative overflow-hidden bg-white font-sans text-stone-900 animate-fade-in">
      
      <Sidebar 
        view={view} 
        setView={setView} 
        isSidebarOpen={isSidebarOpen} 
        setIsSidebarOpen={setIsSidebarOpen}
        isSidebarCollapsed={isSidebarCollapsed}
        setIsSidebarCollapsed={setIsSidebarCollapsed}
        userLocation={userLocation}
        weatherInfo={weatherInfo}
      />

      {/* Mobile Overlay */}
      {isSidebarOpen && (
        <div 
          className="fixed inset-0 bg-stone-900/50 backdrop-blur-sm z-30 md:hidden"
          onClick={() => setIsSidebarOpen(false)}
        />
      )}

      {/* Main Content */}
      <main className="flex-1 flex flex-col h-full relative z-10 w-full bg-transparent transition-all duration-300">
        
        {/* Mobile Header Toggle */}
        <div className="md:hidden flex items-center justify-between p-4 bg-white/80 backdrop-blur-md border-b border-stone-200 sticky top-0 z-20">
          <button onClick={() => setIsSidebarOpen(true)} className="text-farm-800 p-2 hover:bg-stone-100 rounded-lg">
            <Menu size={24} />
          </button>
          <span className="text-farm-900 font-bold text-lg tracking-tight">{getHeaderTitle()}</span>
          <div className="w-6" />
        </div>

        {/* View Routing */}
        {view === 'chat' && (
          <>
            <div className="flex-1 overflow-y-auto p-4 md:p-8 scroll-smooth bg-white">
              <div className="max-w-4xl mx-auto min-h-full flex flex-col pb-4">
                
                {/* Chat Header */}
                <div className="bg-gradient-to-r from-farm-500 to-blue-500 rounded-3xl p-6 md:p-8 text-white mb-6 flex justify-between items-center shadow-lg shadow-blue-500/20">
                   <div>
                      <h1 className="text-2xl md:text-3xl font-black mb-1 tracking-tight">IA & Fitossanidade</h1>
                      <p className="text-blue-100 text-sm font-medium opacity-90">Parceria EMATER & Inovação no Campo</p>
                   </div>
                   <div className="bg-white/20 p-3 rounded-2xl backdrop-blur-sm">
                      <Bot size={32} className="text-white" />
                   </div>
                </div>

                {/* Quick Actions */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-8">
                   <button className="bg-white border border-stone-100 shadow-sm rounded-2xl p-6 flex flex-col items-center text-center hover:shadow-md hover:border-blue-100 transition-all group cursor-pointer">
                      <div className="w-14 h-14 bg-blue-50 text-blue-600 rounded-full flex items-center justify-center mb-3 group-hover:scale-110 transition-transform">
                         <Camera size={26} />
                      </div>
                      <h3 className="font-bold text-stone-800 text-lg">Diagnóstico Visual</h3>
                      <p className="text-xs text-stone-500 font-medium">Identificar pragas/doenças</p>
                   </button>
                   <button className="bg-white border border-stone-100 shadow-sm rounded-2xl p-6 flex flex-col items-center text-center hover:shadow-md hover:border-green-100 transition-all group cursor-pointer">
                      <div className="w-14 h-14 bg-green-50 text-green-600 rounded-full flex items-center justify-center mb-3 group-hover:scale-110 transition-transform">
                         <Bot size={26} />
                      </div>
                      <h3 className="font-bold text-stone-800 text-lg">Consultor Virtual</h3>
                      <p className="text-xs text-stone-500 font-medium">Tire dúvidas de manejo</p>
                   </button>
                </div>

                {/* Messages */}
                {messages.map((msg) => (
                  <ChatMessage 
                    key={msg.id} 
                    message={msg} 
                    isPlaying={playingMessageId === msg.id}
                    onToggleAudio={handleToggleAudio}
                  />
                ))}
                <div ref={messagesEndRef} />
              </div>
            </div>
            
            {/* Audio Indicator */}
            {audioStopper && (
              <div className="absolute bottom-28 right-6 z-30 animate-fade-in">
                 <button 
                   onClick={stopAudio}
                   className="flex items-center gap-2 bg-farm-600 text-white pl-3 pr-4 py-3 rounded-full shadow-xl hover:bg-red-600 transition-colors border border-white/20"
                 >
                    <span className="relative flex h-3 w-3">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-white opacity-75"></span>
                      <span className="relative inline-flex rounded-full h-3 w-3 bg-white"></span>
                    </span>
                    <span className="text-sm font-bold">Ouvindo...</span>
                    <div className="h-4 w-[1px] bg-white/20 mx-1"></div>
                    <Square size={14} fill="currentColor" />
                 </button>
              </div>
            )}

            <InputArea onSendMessage={handleSendMessage} isLoading={isLoading} />
          </>
        )}

        {view === 'planner' && <CropPlanner userLocation={userLocation} />}
        {view === 'cameras' && <CameraGrid />}
        {view === 'automations' && <AutomationControl />}
        {view === 'dashboard' && <FarmDashboard />}
        {view === 'emater' && <EmaterChannel />}
        {view === 'presentation' && <SystemPresentation />}
        {view === 'settings' && <Settings />}

      </main>
    </div>
  );
};

export default App;
