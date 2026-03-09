import React, { useState, useRef, useEffect } from 'react';
import axios from 'axios';
import { Mic, Send, Volume2, User as UserIcon, Bot } from 'lucide-react';
import './App.css';

const API_BASE_URL = 'http://localhost:5033/api/chat'; // Cập nhật đúng port của backend

function App() {
  const [messages, setMessages] = useState([]);
  const [isRecording, setIsRecording] = useState(false);
  const [inputText, setInputText] = useState('');
  const [status, setStatus] = useState('');
  const [chatId, setChatId] = useState(null);
  
  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);
  const messagesEndRef = useRef(null);

  // Cuộn xuống tin nhắn mới nhất
  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  // Tạo session mới khi mở app
  useEffect(() => {
    const createSession = async () => {
      try {
        const response = await axios.post(`${API_BASE_URL}/sessions`, {});
        setChatId(response.data.chatId);
      } catch (err) {
        console.error("Lỗi tạo session:", err);
        const errorMsg = err.response?.data?.message || err.message || 'Lỗi không xác định';
        setStatus(`Lỗi khởi tạo: ${errorMsg}. Kiểm tra Database hoặc BE.`);
      }
    };
    createSession();
  }, []);

  const handleSendMessage = async () => {
    if (!inputText.trim()) return;
    if (!chatId) {
      setStatus('Lỗi: Phiên trò chuyện chưa được khởi tạo. Vui lòng tải lại trang.');
      return;
    }

    const userMessage = { role: 'user', content: inputText };
    setMessages(prev => [...prev, userMessage]);
    setInputText('');
    setStatus('Đang đợi phản hồi...');

    try {
      const response = await axios.post(`${API_BASE_URL}/${chatId}`, {
        question: inputText
      });
      
      const assistantMessage = { role: 'assistant', content: response.data.answer };
      setMessages(prev => [...prev, assistantMessage]);
      setStatus('');
    } catch (err) {
      console.error("Lỗi gửi tin nhắn:", err);
      const errorMsg = err.response?.data?.message || err.message || 'Không thể nhận câu trả lời.';
      setStatus(`Lỗi: ${errorMsg}`);
    }
  };

  const startTimeRef = useRef(null);

  const startRecording = async () => {
    try {
      // Ngăn chặn việc start chồng lấn
      if (isRecording) return;

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];
      startTimeRef.current = Date.now();

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) audioChunksRef.current.push(event.data);
      };

      recorder.onstop = async () => {
        const duration = Date.now() - startTimeRef.current;
        if (duration < 500 || audioChunksRef.current.length === 0) {
          console.warn("Ghi âm quá ngắn hoặc không có dữ liệu.");
          setStatus('Vui lòng giữ lâu hơn một chút nhé!');
          return;
        }

        const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        
        try {
          setStatus('Đang tối ưu âm thanh...');
          const wavBlob = await convertToWav(audioBlob);
          sendVoiceMessage(wavBlob);
        } catch (err) {
          console.error("Lỗi chuyển đổi âm thanh:", err);
          setStatus('Lỗi: Bạn hãy thử nói lại lần nữa nhé.');
        }
      };

      recorder.start();
      setIsRecording(true);
      setStatus('Đang nghe...');
    } catch (err) {
      console.error("Lỗi truy cập micro:", err);
      setStatus('Lỗi: Không thể truy cập micro.');
    }
  };

  // Hàm chuyển đổi âm thanh sang chuẩn WAV 16kHz Mono (Chuẩn Whisper)
  const convertToWav = async (blob) => {
    console.log("Đang bắt đầu chuyển đổi Blob WebM sang WAV. Size gốc:", blob.size);
    const audioContext = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 16000 });
    const arrayBuffer = await blob.arrayBuffer();
    
    try {
      const audioBuffer = await audioContext.decodeAudioData(arrayBuffer);
      console.log("Đã giải mã âm thanh. Thời lượng:", audioBuffer.duration, "s");
      
      const channelData = audioBuffer.getChannelData(0); // Lấy kênh mono đầu tiên
      
      // Kiểm tra âm lượng (RMS)
      let sum = 0;
      for (let i = 0; i < channelData.length; i++) {
        sum += channelData[i] * channelData[i];
      }
      const rms = Math.sqrt(sum / channelData.length);
      console.log("Âm lượng trung bình (RMS):", rms);

      if (rms < 0.01) {
        console.warn("Âm thanh quá nhỏ hoặc im lặng.");
        setStatus("Cảnh báo: Micro không nghe thấy tiếng. Hãy nói to hơn nhé!");
      }
      
      const wavBuffer = encodeWAV(channelData, 16000);
      const wavBlob = new Blob([wavBuffer], { type: 'audio/wav' });
      console.log("Chuyển đổi hoàn tất. Size WAV:", wavBlob.size);
      return wavBlob;
    } catch (e) {
      console.error("Lỗi khi giải mã Audio Data:", e);
      throw e;
    }
  };

  const encodeWAV = (samples, sampleRate) => {
    const buffer = new ArrayBuffer(44 + samples.length * 2);
    const view = new DataView(buffer);

    const writeString = (view, offset, string) => {
      for (let i = 0; i < string.length; i++) {
        view.setUint8(offset + i, string.charCodeAt(i));
      }
    };

    /* RIFF identifier */
    writeString(view, 0, 'RIFF');
    /* file length */
    view.setUint32(4, 36 + samples.length * 2, true);
    /* RIFF type */
    writeString(view, 8, 'WAVE');
    /* format chunk identifier */
    writeString(view, 12, 'fmt ');
    /* format chunk length */
    view.setUint32(16, 16, true);
    /* sample format (raw) */
    view.setUint16(20, 1, true);
    /* channel count */
    view.setUint16(22, 1, true);
    /* sample rate */
    view.setUint32(24, sampleRate, true);
    /* byte rate (sample rate * block align) */
    view.setUint32(28, sampleRate * 2, true);
    /* block align (channel count * bytes per sample) */
    view.setUint16(32, 2, true);
    /* bits per sample */
    view.setUint16(34, 16, true);
    /* data chunk identifier */
    writeString(view, 36, 'data');
    /* data chunk length */
    view.setUint32(40, samples.length * 2, true);

    // Write PCM samples
    let offset = 44;
    for (let i = 0; i < samples.length; i++, offset += 2) {
      const s = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
    }

    return buffer;
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      setStatus('Đang xử lý âm thanh...');
    } else {
      setIsRecording(false);
    }
  };

  const sendVoiceMessage = async (audioBlob) => {
    const formData = new FormData();
    formData.append('audioFile', audioBlob, 'voice_recording.wav');

    try {
      const response = await axios.post(`${API_BASE_URL}/${chatId}/voice-ask`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });

      console.log("Tìm thấy dữ liệu từ Backend:", response.data);

      // Hiển thị nội dung bạn đã nói (Sửa Transcription -> transcription cho đúng chuẩn camelCase của JSON)
      const userText = response.data.transcription || response.data.Transcription;
      const userMessage = { role: 'user', content: userText ? `🎤 ${userText}` : '🎤 (Không nhận diện được lời nói)' };
      setMessages(prev => [...prev, userMessage]);

      const assistantMessage = { role: 'assistant', content: response.data.answer || response.data.Answer };
      setMessages(prev => [...prev, assistantMessage]);
      setStatus('');
    } catch (err) {
      console.error("Lỗi xử lý giọng nói:", err);
      const errorMsg = err.response?.data?.message || err.message || 'Vui lòng nói lại rõ hơn.';
      setStatus(`Lỗi: ${errorMsg}`);
    }
  };

  return (
    <div className="chat-container">
      <div className="chat-header">
        <h1>Tư vấn Hướng nghiệp AI</h1>
        <div style={{ display: 'flex', gap: '8px' }}>
          <div style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#10b981' }}></div>
          <small style={{ color: '#64748b', fontWeight: 500 }}>Hệ thống sẵn sàng</small>
        </div>
      </div>

      <div className="messages-list">
        {messages.length === 0 ? (
          <div className="empty-state">
            <div className="empty-icon">
              <Bot size={32} />
            </div>
            <h3>Chào mừng bạn đến với AI Career!</h3>
            <p>Tôi có thể giúp bạn tìm hiểu về ngành học, lộ trình sự nghiệp <br/> và các xu hướng công nghệ mới nhất.</p>
          </div>
        ) : (
          messages.map((msg, index) => (
            <div key={index} className={`message ${msg.role}`}>
              <div className="message-info">
                {msg.role === 'user' ? <UserIcon size={12} /> : <Bot size={12} />}
                <span>{msg.role === 'user' ? 'BẠN' : 'AI CAREER'}</span>
              </div>
              <div className="message-content">
                {msg.content}
              </div>
            </div>
          ))
        )}
        <div ref={messagesEndRef} />
      </div>

      <div className="status-container">
        {status && (
          <div className="status-text">
            <div className="typing-dot"></div>
            {status}
          </div>
        )}
      </div>

      <div className="chat-input-area">
        <button 
          className={`action-btn voice-btn ${isRecording ? 'recording' : ''}`}
          onMouseDown={startRecording}
          onMouseUp={stopRecording}
          onTouchStart={startRecording}
          onTouchEnd={stopRecording}
          title="Nhấn và giữ để nói"
        >
          <Mic size={20} />
        </button>

        <div className="input-wrapper">
          <input 
            type="text" 
            className="chat-input"
            placeholder="Đặt câu hỏi về sự nghiệp của bạn..." 
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onKeyPress={(e) => e.key === 'Enter' && handleSendMessage()}
            disabled={status === 'Đang nghe...'}
          />
        </div>

        <button 
          className="action-btn send-btn"
          onClick={handleSendMessage}
          disabled={!inputText.trim()}
        >
          <Send size={20} />
        </button>
      </div>
    </div>
  );
}

export default App;
