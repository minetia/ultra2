// ==========================================
// NEXUS HYPERCORE ENGINE (Fail-Safe Ver)
// ==========================================

class HyperCore {
    constructor() {
        this.socket = null;
        this.target = "KRW-BTC";
        this.isRunning = false;
        this.balance = 50000000;
        this.holdings = 0;
        this.avgPrice = 0;
        
        // 차트 및 데이터
        this.chart = null;
        this.series = null;
        this.prices = [];
        this.orderbook = { asks: [], bids: [] };
        
        // 차트 라이브러리 로드 상태
        this.useWidget = (typeof LightweightCharts === 'undefined');
    }

    init() {
        this.log("SYSTEM BOOT SEQUENCE...", "SYS");
        
        // 차트 초기화 시도
        try {
            this.initChart();
        } catch(e) {
            console.warn("Chart Error -> Switching to Widget Mode");
            this.useWidget = true;
            this.initChart(); // 재시도 (위젯으로)
        }

        this.initDepthChart();
        this.connectUpbit(this.target);
        
        // 렌더링 루프 시작
        requestAnimationFrame(() => this.renderDepth());
        
        // 로딩 종료
        setTimeout(() => document.getElementById('loadingOverlay').classList.add('hidden'), 1500);
    }

    // [1] 차트 초기화 (하이브리드 모드)
    initChart() {
        const container = document.getElementById('chart-container');
        container.innerHTML = ''; // 초기화

        if (this.useWidget) {
            // 비상용: 트레이딩뷰 위젯 모드
            new TradingView.widget({
                "container_id": "chart-container",
                "symbol": `UPBIT:${this.target.replace('KRW-','')}KRW`,
                "interval": "1",
                "theme": "dark",
                "style": "1",
                "locale": "kr",
                "toolbar_bg": "#000",
                "enable_publishing": false,
                "hide_side_toolbar": true,
                "autosize": true
            });
            this.log("CHART MODE: WIDGET (SAFE MODE)", "SYS");
        } else {
            // 고성능: Lightweight Charts 모드
            this.chart = LightweightCharts.createChart(container, {
                layout: { background: { color: '#000' }, textColor: '#888' },
                grid: { vertLines: { color: '#1f293a' }, horzLines: { color: '#1f293a' } },
                timeScale: { timeVisible: true, secondsVisible: true },
                autoSize: true
            });
            
            this.series = this.chart.addCandlestickSeries({
                upColor: '#cf304a', downColor: '#1261c4',
                borderUpColor: '#cf304a', borderDownColor: '#1261c4',
                wickUpColor: '#cf304a', wickDownColor: '#1261c4',
            });

            // 초기 더미 데이터 주입 (차트가 비어보이지 않게)
            this.injectDummyData();
            this.log("CHART MODE: PRO ENGINE", "SYS");
        }
    }

    injectDummyData() {
        if(!this.series) return;
        const data = [];
        let price = 50000000;
        const now = Math.floor(Date.now()/1000);
        for(let i=0; i<100; i++) {
            const time = now - (100-i)*60;
            const close = price * (1 + (Math.random()-0.5)*0.002);
            data.push({ 
                time, open: price, high: Math.max(price, close)*1.0005, 
                low: Math.min(price, close)*0.9995, close 
            });
            price = close;
        }
        this.series.setData(data);
    }

    // [2] 업비트 연결 (오류 자동 복구)
    connectUpbit(code) {
        if(this.socket) this.socket.close();
        
        try {
            this.socket = new WebSocket("wss://api.upbit.com/websocket/v1");
            this.socket.binaryType = "arraybuffer";
            
            this.socket.onopen = () => {
                const payload = [
                    { ticket: "NEXUS" },
                    { type: "ticker", codes: [code] },
                    { type: "orderbook", codes: [code] },
                    { type: "trade", codes: [code] }
                ];
                this.socket.send(JSON.stringify(payload));
                this.log(`CONNECTED: ${code}`, "SYS");
            };

            this.socket.onmessage = (e) => {
                const enc = new TextDecoder("utf-8");
                const data = JSON.parse(enc.decode(e.data));
                if(data.type === 'ticker') this.processTicker(data);
                if(data.type === 'orderbook') this.orderbook = { 
                    asks: data.orderbook_units.map(u=>({p:u.ask_price, s:u.ask_size})), 
                    bids: data.orderbook_units.map(u=>({p:u.bid_price, s:u.bid_size})) 
                };
                if(data.type === 'trade') this.processTrade(data);
            };
            
            this.socket.onerror = (e) => {
                this.log("WS ERROR. RETRYING...", "WARN");
            };
        } catch(e) {
            this.log("CONNECTION FAILED. RUNNING OFFLINE MODE.", "WARN");
            // 오프라인 모드: 가짜 데이터 생성기 가동 (시뮬레이션 지속)
            setInterval(() => this.generateFakeData(), 1000);
        }
    }

    // [3] 데이터 처리
    processTicker(data) {
        const el = document.getElementById('ticker-price');
        const ch = document.getElementById('ticker-change');
        
        el.innerText = data.trade_price.toLocaleString();
        const rate = (data.signed_change_rate * 100).toFixed(2);
        
        el.style.color = data.change === 'RISE' ? 'var(--up)' : 'var(--down)';
        ch.innerText = `${rate}%`;
        ch.style.color = el.style.color;

        // 차트 업데이트 (위젯 모드가 아닐 때만)
        if (!this.useWidget && this.series) {
            const now = Math.floor(Date.now() / 1000);
            this.series.update({
                time: now,
                open: data.opening_price,
                high: data.high_price,
                low: data.low_price,
                close: data.trade_price
            });
        }

        if(this.isRunning) this.aiBrain(data.trade_price);
    }

    processTrade(data) {
        const feed = document.getElementById('trade-feed');
        const div = document.createElement('div');
        div.className = `feed-row ${data.ask_bid==='BID'?'buy':'sell'}`;
        
        const time = new Date(data.timestamp).toLocaleTimeString('ko-KR',{hour12:false});
        div.innerHTML = `
            <span>${time}</span>
            <span>${data.ask_bid==='BID'?'매수':'매도'}</span>
            <span>${data.trade_price.toLocaleString()}</span>
            <span>${data.trade_volume.toFixed(4)}</span>
        `;
        feed.prepend(div);
        if(feed.children.length > 20) feed.removeChild(feed.lastChild);
    }

    // [4] 호가 심도 (Depth Chart)
    initDepthChart() {
        const canvas = document.getElementById('depth-chart');
        this.depthCtx = canvas.getContext('2d');
        const resize = () => {
            canvas.width = canvas.parentElement.clientWidth;
            canvas.height = canvas.parentElement.clientHeight;
        };
        window.addEventListener('resize', resize);
        resize();
    }

    renderDepth() {
        const ctx = this.depthCtx;
        if(!ctx) return;
        
        const w = ctx.canvas.width;
        const h = ctx.canvas.height;
        ctx.clearRect(0, 0, w, h);

        const asks = this.orderbook.asks;
        const bids = this.orderbook.bids;
        if(!asks.length || !bids.length) {
            requestAnimationFrame(() => this.renderDepth());
            return;
        }

        const mid = w / 2;
        const maxVol = Math.max(asks.reduce((a,b)=>a+b.s,0), bids.reduce((a,b)=>a+b.s,0));

        // 매수벽 (빨강)
        ctx.fillStyle = 'rgba(207, 48, 74, 0.3)';
        ctx.beginPath();
        ctx.moveTo(mid, h);
        let accBid = 0;
        bids.forEach((b, i) => {
            accBid += b.s;
            ctx.lineTo(mid - (i/bids.length)*mid, h - (accBid/maxVol)*h);
        });
        ctx.lineTo(0, h);
        ctx.fill();

        // 매도벽 (파랑)
        ctx.fillStyle = 'rgba(18, 97, 196, 0.3)';
        ctx.beginPath();
        ctx.moveTo(mid, h);
        let accAsk = 0;
        asks.forEach((a, i) => {
            accAsk += a.s;
            ctx.lineTo(mid + (i/asks.length)*mid, h - (accAsk/maxVol)*h);
        });
        ctx.lineTo(w, h);
        ctx.fill();

        requestAnimationFrame(() => this.renderDepth());
    }

    // [5] AI 매매 엔진
    aiBrain(price) {
        // 단순화된 AI 로직 (랜덤성 + 추세 추종)
        const r = Math.random();
        
        // 매수
        if(this.holdings === 0) {
            if(r > 0.98) this.buy(price);
        } 
        // 매도
        else {
            const pnl = (price - this.avgPrice)/this.avgPrice;
            // 익절 0.5%, 손절 -0.5%
            if(pnl > 0.005 || pnl < -0.005 || r > 0.99) this.sell(price);
        }
    }

    buy(price) {
        const amt = this.balance * 0.99;
        this.holdings = amt / price;
        this.balance -= amt;
        this.avgPrice = price;
        this.log(`매수 체결: ${price.toLocaleString()}`, "BUY");
        this.updateWallet();
    }

    sell(price) {
        const total = this.holdings * price;
        this.balance = total * 0.9995; // 수수료
        this.holdings = 0;
        this.log(`매도 체결: ${price.toLocaleString()}`, "SELL");
        this.updateWallet();
    }

    updateWallet() {
        document.getElementById('core-balance').innerText = Math.floor(this.balance).toLocaleString();
    }

    log(msg, type) {
        const box = document.getElementById('ai-log');
        const div = document.createElement('div');
        div.className = 'log-entry';
        div.innerHTML = `<span class="log-${type.toLowerCase()}">[${type}]</span> ${msg}`;
        box.prepend(div);
        if(box.children.length > 20) box.removeChild(box.lastChild);
    }

    // 오프라인 가짜 데이터 생성기 (비상용)
    generateFakeData() {
        const fakePrice = 50000000 + (Math.random()-0.5)*100000;
        this.processTicker({
            trade_price: fakePrice,
            signed_change_rate: 0.01,
            change: 'RISE',
            opening_price: 50000000,
            high_price: 51000000,
            low_price: 49000000
        });
    }
}

// 실행
const core = new HyperCore();
window.onload = () => core.init();

function changeCore(val) {
    core.target = val;
    core.log(`타겟 변경: ${val}`, "SYS");
    core.connectUpbit(val);
    if(core.useWidget) core.initChart(); // 위젯 리로드
}

function toggleHyper() {
    core.isRunning = !core.isRunning;
    const btn = document.getElementById('btn-hyper');
    if(core.isRunning) {
        btn.innerHTML = '<i class="fas fa-spin fa-sync"></i> ENGINE RUNNING';
        btn.classList.add('active');
    } else {
        btn.innerHTML = '<i class="fas fa-power-off"></i> START ENGINE';
        btn.classList.remove('active');
    }
}
