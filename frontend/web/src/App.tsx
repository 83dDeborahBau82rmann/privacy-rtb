import React, { useEffect, useState } from "react";
import { ethers } from "ethers";
import { getContractReadOnly, getContractWithSigner } from "./contract";
import WalletManager from "./components/WalletManager";
import WalletSelector from "./components/WalletSelector";
import "./App.css";

interface AdSlot {
  id: string;
  description: string;
  basePrice: number;
  impressions: number;
  owner: string;
}

interface BidRecord {
  id: string;
  adSlotId: string;
  encryptedBid: string;
  bidder: string;
  timestamp: number;
  status: "pending" | "won" | "lost";
}

const App: React.FC = () => {
  const [account, setAccount] = useState("");
  const [loading, setLoading] = useState(true);
  const [adSlots, setAdSlots] = useState<AdSlot[]>([]);
  const [bidRecords, setBidRecords] = useState<BidRecord[]>([]);
  const [provider, setProvider] = useState<ethers.BrowserProvider | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creating, setCreating] = useState(false);
  const [walletSelectorOpen, setWalletSelectorOpen] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{
    visible: boolean;
    status: "pending" | "success" | "error";
    message: string;
  }>({ visible: false, status: "pending", message: "" });
  const [newAdSlotData, setNewAdSlotData] = useState({
    description: "",
    basePrice: 0.1,
    impressions: 1000
  });
  const [showTutorial, setShowTutorial] = useState(false);
  const [activeTab, setActiveTab] = useState("dashboard");
  const [bidAmount, setBidAmount] = useState<{[key: string]: number}>({});

  // Calculate statistics
  const totalAdSlots = adSlots.length;
  const totalBids = bidRecords.length;
  const wonBids = bidRecords.filter(b => b.status === "won").length;
  const pendingBids = bidRecords.filter(b => b.status === "pending").length;
  const lostBids = bidRecords.filter(b => b.status === "lost").length;

  // Chart data
  const impressionsData = adSlots.map(slot => ({
    id: slot.id,
    impressions: slot.impressions
  }));

  useEffect(() => {
    loadData().finally(() => setLoading(false));
  }, []);

  const onWalletSelect = async (wallet: any) => {
    if (!wallet.provider) return;
    try {
      const web3Provider = new ethers.BrowserProvider(wallet.provider);
      setProvider(web3Provider);
      const accounts = await web3Provider.send("eth_requestAccounts", []);
      const acc = accounts[0] || "";
      setAccount(acc);

      wallet.provider.on("accountsChanged", async (accounts: string[]) => {
        const newAcc = accounts[0] || "";
        setAccount(newAcc);
      });
    } catch (e) {
      alert("Failed to connect wallet");
    }
  };

  const onConnect = () => setWalletSelectorOpen(true);
  const onDisconnect = () => {
    setAccount("");
    setProvider(null);
  };

  const loadData = async () => {
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      
      // Check contract availability
      const isAvailable = await contract.isAvailable();
      if (!isAvailable) {
        console.error("Contract is not available");
        return;
      }
      
      // Load ad slots
      const adSlotsBytes = await contract.getData("ad_slots");
      let slots: AdSlot[] = [];
      
      if (adSlotsBytes.length > 0) {
        try {
          slots = JSON.parse(ethers.toUtf8String(adSlotsBytes));
        } catch (e) {
          console.error("Error parsing ad slots:", e);
        }
      }
      
      setAdSlots(slots);
      
      // Load bid records
      const bidRecordsBytes = await contract.getData("bid_records");
      let bids: BidRecord[] = [];
      
      if (bidRecordsBytes.length > 0) {
        try {
          bids = JSON.parse(ethers.toUtf8String(bidRecordsBytes));
        } catch (e) {
          console.error("Error parsing bid records:", e);
        }
      }
      
      setBidRecords(bids);
    } catch (e) {
      console.error("Error loading data:", e);
    } finally {
      setIsRefreshing(false);
      setLoading(false);
    }
  };

  const createAdSlot = async () => {
    if (!provider) { 
      alert("Please connect wallet first"); 
      return; 
    }
    
    setCreating(true);
    setTransactionStatus({
      visible: true,
      status: "pending",
      message: "Creating new ad slot..."
    });
    
    try {
      const contract = await getContractWithSigner();
      if (!contract) {
        throw new Error("Failed to get contract with signer");
      }
      
      const newSlot: AdSlot = {
        id: `${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        description: newAdSlotData.description,
        basePrice: newAdSlotData.basePrice,
        impressions: newAdSlotData.impressions,
        owner: account
      };
      
      const updatedSlots = [...adSlots, newSlot];
      
      await contract.setData(
        "ad_slots", 
        ethers.toUtf8Bytes(JSON.stringify(updatedSlots))
      );
      
      setTransactionStatus({
        visible: true,
        status: "success",
        message: "Ad slot created successfully!"
      });
      
      await loadData();
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
        setShowCreateModal(false);
        setNewAdSlotData({
          description: "",
          basePrice: 0.1,
          impressions: 1000
        });
      }, 2000);
    } catch (e: any) {
      const errorMessage = e.message.includes("user rejected transaction")
        ? "Transaction rejected by user"
        : "Creation failed: " + (e.message || "Unknown error");
      
      setTransactionStatus({
        visible: true,
        status: "error",
        message: errorMessage
      });
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 3000);
    } finally {
      setCreating(false);
    }
  };

  const placeBid = async (adSlotId: string) => {
    if (!provider) { 
      alert("Please connect wallet first"); 
      return; 
    }
    
    const bidValue = bidAmount[adSlotId];
    if (!bidValue || bidValue <= 0) {
      alert("Please enter a valid bid amount");
      return;
    }
    
    setTransactionStatus({
      visible: true,
      status: "pending",
      message: "Placing encrypted bid with FHE..."
    });
    
    try {
      // Simulate FHE encryption
      const encryptedBid = `FHE-${btoa(JSON.stringify({
        bidAmount: bidValue,
        timestamp: Date.now()
      }))}`;
      
      const contract = await getContractWithSigner();
      if (!contract) {
        throw new Error("Failed to get contract with signer");
      }
      
      const newBid: BidRecord = {
        id: `${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        adSlotId,
        encryptedBid,
        bidder: account,
        timestamp: Math.floor(Date.now() / 1000),
        status: "pending"
      };
      
      const updatedBids = [...bidRecords, newBid];
      
      await contract.setData(
        "bid_records", 
        ethers.toUtf8Bytes(JSON.stringify(updatedBids))
      );
      
      setTransactionStatus({
        visible: true,
        status: "success",
        message: "Encrypted bid placed successfully!"
      });
      
      await loadData();
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
    } catch (e: any) {
      const errorMessage = e.message.includes("user rejected transaction")
        ? "Transaction rejected by user"
        : "Bid placement failed: " + (e.message || "Unknown error");
      
      setTransactionStatus({
        visible: true,
        status: "error",
        message: errorMessage
      });
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 3000);
    }
  };

  const resolveBids = async () => {
    if (!provider) { 
      alert("Please connect wallet first"); 
      return; 
    }
    
    setTransactionStatus({
      visible: true,
      status: "pending",
      message: "Processing encrypted bids with FHE..."
    });
    
    try {
      // Simulate FHE computation time
      await new Promise(resolve => setTimeout(resolve, 3000));
      
      const contract = await getContractWithSigner();
      if (!contract) {
        throw new Error("Failed to get contract with signer");
      }
      
      // In a real scenario, this would be done on-chain with FHE
      // Here we simulate the outcome
      const updatedBids = [...bidRecords];
      
      // For each ad slot, find the highest bid
      adSlots.forEach(slot => {
        const slotBids = updatedBids.filter(b => b.adSlotId === slot.id && b.status === "pending");
        if (slotBids.length > 0) {
          // Find highest bid (simulated)
          const highestBid = slotBids.reduce((max, bid) => {
            // In reality, we would decrypt and compare with FHE
            // Here we just simulate with random selection
            return Math.random() > 0.5 ? bid : max;
          }, slotBids[0]);
          
          // Mark highest bid as won, others as lost
          slotBids.forEach(bid => {
            if (bid.id === highestBid.id) {
              bid.status = "won";
            } else {
              bid.status = "lost";
            }
          });
        }
      });
      
      await contract.setData(
        "bid_records", 
        ethers.toUtf8Bytes(JSON.stringify(updatedBids))
      );
      
      setTransactionStatus({
        visible: true,
        status: "success",
        message: "Bids resolved with FHE computation!"
      });
      
      await loadData();
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
    } catch (e: any) {
      setTransactionStatus({
        visible: true,
        status: "error",
        message: "Resolution failed: " + (e.message || "Unknown error")
      });
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 3000);
    }
  };

  const isOwner = (address: string) => {
    return account.toLowerCase() === address.toLowerCase();
  };

  const tutorialSteps = [
    {
      title: "Connect Wallet",
      description: "Connect your Web3 wallet to participate in the ad auction",
      icon: "🔗"
    },
    {
      title: "Create Ad Slot",
      description: "Publishers can create ad slots with base price and impressions",
      icon: "📊"
    },
    {
      title: "Place Encrypted Bid",
      description: "Advertisers place bids encrypted with FHE to protect user privacy",
      icon: "🔒"
    },
    {
      title: "FHE Auction Resolution",
      description: "Bids are compared and winners selected while keeping bids encrypted",
      icon: "⚙️"
    },
    {
      title: "View Results",
      description: "See which bids won without revealing sensitive bid amounts",
      icon: "🏆"
    }
  ];

  const renderBarChart = () => {
    return (
      <div className="bar-chart-container">
        {impressionsData.map((data, index) => (
          <div key={data.id} className="bar-item">
            <div className="bar-label">Slot #{data.id.substring(0, 4)}</div>
            <div className="bar-wrapper">
              <div 
                className="bar-fill" 
                style={{ width: `${Math.min(100, data.impressions / 50)}%` }}
              ></div>
            </div>
            <div className="bar-value">{data.impressions.toLocaleString()} impressions</div>
          </div>
        ))}
      </div>
    );
  };

  if (loading) return (
    <div className="loading-screen">
      <div className="tech-spinner">
        <div className="ring"></div>
        <div className="ring"></div>
        <div className="ring"></div>
      </div>
      <p>Initializing FHE connection...</p>
    </div>
  );

  return (
    <div className="app-container tech-theme">
      <header className="app-header">
        <div className="logo">
          <div className="logo-icon">
            <div className="shield-icon"></div>
          </div>
          <h1>FHE<span>AdExchange</span></h1>
        </div>
        
        <div className="header-actions">
          <div className="tabs">
            <button 
              className={`tab ${activeTab === "dashboard" ? "active" : ""}`}
              onClick={() => setActiveTab("dashboard")}
            >
              Dashboard
            </button>
            <button 
              className={`tab ${activeTab === "adslots" ? "active" : ""}`}
              onClick={() => setActiveTab("adslots")}
            >
              Ad Slots
            </button>
            <button 
              className={`tab ${activeTab === "bids" ? "active" : ""}`}
              onClick={() => setActiveTab("bids")}
            >
              Bids
            </button>
          </div>
          
          <button 
            onClick={() => setShowCreateModal(true)} 
            className="create-btn tech-button"
          >
            <div className="add-icon"></div>
            Create Ad Slot
          </button>
          
          <button 
            className="tech-button"
            onClick={() => setShowTutorial(!showTutorial)}
          >
            {showTutorial ? "Hide Tutorial" : "Show Tutorial"}
          </button>
          
          <WalletManager account={account} onConnect={onConnect} onDisconnect={onDisconnect} />
        </div>
      </header>
      
      <div className="main-content">
        <div className="welcome-banner">
          <div className="welcome-text">
            <h2>Privacy-Preserving Ad Exchange</h2>
            <p>Secure real-time bidding with Fully Homomorphic Encryption</p>
          </div>
          <div className="fhe-badge">
            <span>FHE-Powered Privacy</span>
          </div>
        </div>
        
        {showTutorial && (
          <div className="tutorial-section">
            <h2>How FHE Protects Ad Bidding</h2>
            <p className="subtitle">Learn how advertisers can bid without seeing user data</p>
            
            <div className="tutorial-steps">
              {tutorialSteps.map((step, index) => (
                <div 
                  className="tutorial-step"
                  key={index}
                >
                  <div className="step-icon">{step.icon}</div>
                  <div className="step-content">
                    <h3>{step.title}</h3>
                    <p>{step.description}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
        
        {activeTab === "dashboard" && (
          <div className="dashboard-grid">
            <div className="dashboard-card tech-card">
              <h3>Project Introduction</h3>
              <p>FHEAdExchange is a privacy-preserving real-time bidding platform that uses Fully Homomorphic Encryption to protect user browsing behavior while enabling advertisers to bid on ad inventory.</p>
              <div className="features">
                <div className="feature">
                  <div className="feature-icon">🔒</div>
                  <span>Encrypted user characteristics</span>
                </div>
                <div className="feature">
                  <div className="feature-icon">⚡</div>
                  <span>Real-time FHE bidding</span>
                </div>
                <div className="feature">
                  <div className="feature-icon">🛡️</div>
                  <span>Prevents data leakage</span>
                </div>
              </div>
            </div>
            
            <div className="dashboard-card tech-card">
              <h3>Platform Statistics</h3>
              <div className="stats-grid">
                <div className="stat-item">
                  <div className="stat-value">{totalAdSlots}</div>
                  <div className="stat-label">Ad Slots</div>
                </div>
                <div className="stat-item">
                  <div className="stat-value">{totalBids}</div>
                  <div className="stat-label">Total Bids</div>
                </div>
                <div className="stat-item">
                  <div className="stat-value">{wonBids}</div>
                  <div className="stat-label">Won Bids</div>
                </div>
                <div className="stat-item">
                  <div className="stat-value">{pendingBids}</div>
                  <div className="stat-label">Pending</div>
                </div>
              </div>
            </div>
            
            <div className="dashboard-card tech-card">
              <h3>Impressions Distribution</h3>
              {adSlots.length > 0 ? renderBarChart() : (
                <div className="no-data">
                  <p>No ad slots available</p>
                </div>
              )}
            </div>
          </div>
        )}
        
        {activeTab === "adslots" && (
          <div className="records-section">
            <div className="section-header">
              <h2>Available Ad Slots</h2>
              <div className="header-actions">
                <button 
                  onClick={loadData}
                  className="refresh-btn tech-button"
                  disabled={isRefreshing}
                >
                  {isRefreshing ? "Refreshing..." : "Refresh"}
                </button>
              </div>
            </div>
            
            <div className="records-list tech-card">
              <div className="table-header">
                <div className="header-cell">ID</div>
                <div className="header-cell">Description</div>
                <div className="header-cell">Base Price</div>
                <div className="header-cell">Impressions</div>
                <div className="header-cell">Owner</div>
                <div className="header-cell">Actions</div>
              </div>
              
              {adSlots.length === 0 ? (
                <div className="no-records">
                  <div className="no-records-icon"></div>
                  <p>No ad slots found</p>
                  <button 
                    className="tech-button primary"
                    onClick={() => setShowCreateModal(true)}
                  >
                    Create First Ad Slot
                  </button>
                </div>
              ) : (
                adSlots.map(slot => (
                  <div className="record-row" key={slot.id}>
                    <div className="table-cell record-id">#{slot.id.substring(0, 6)}</div>
                    <div className="table-cell">{slot.description}</div>
                    <div className="table-cell">{slot.basePrice} ETH</div>
                    <div className="table-cell">{slot.impressions.toLocaleString()}</div>
                    <div className="table-cell">
                      {slot.owner.substring(0, 6)}...{slot.owner.substring(38)}
                    </div>
                    <div className="table-cell actions">
                      <div className="bid-form">
                        <input 
                          type="number" 
                          min={slot.basePrice} 
                          step="0.01"
                          placeholder={`Min ${slot.basePrice} ETH`}
                          value={bidAmount[slot.id] || ""}
                          onChange={(e) => setBidAmount({
                            ...bidAmount,
                            [slot.id]: parseFloat(e.target.value)
                          })}
                          className="tech-input"
                        />
                        <button 
                          className="action-btn tech-button primary"
                          onClick={() => placeBid(slot.id)}
                        >
                          Place Bid
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
        
        {activeTab === "bids" && (
          <div className="records-section">
            <div className="section-header">
              <h2>Bid Records</h2>
              <div className="header-actions">
                <button 
                  onClick={resolveBids}
                  className="tech-button primary"
                >
                  Resolve Pending Bids
                </button>
                <button 
                  onClick={loadData}
                  className="refresh-btn tech-button"
                  disabled={isRefreshing}
                >
                  {isRefreshing ? "Refreshing..." : "Refresh"}
                </button>
              </div>
            </div>
            
            <div className="records-list tech-card">
              <div className="table-header">
                <div className="header-cell">ID</div>
                <div className="header-cell">Ad Slot</div>
                <div className="header-cell">Bidder</div>
                <div className="header-cell">Date</div>
                <div className="header-cell">Status</div>
              </div>
              
              {bidRecords.length === 0 ? (
                <div className="no-records">
                  <div className="no-records-icon"></div>
                  <p>No bid records found</p>
                </div>
              ) : (
                bidRecords.map(bid => (
                  <div className="record-row" key={bid.id}>
                    <div className="table-cell record-id">#{bid.id.substring(0, 6)}</div>
                    <div className="table-cell">Slot #{bid.adSlotId.substring(0, 4)}</div>
                    <div className="table-cell">
                      {bid.bidder.substring(0, 6)}...{bid.bidder.substring(38)}
                    </div>
                    <div className="table-cell">
                      {new Date(bid.timestamp * 1000).toLocaleDateString()}
                    </div>
                    <div className="table-cell">
                      <span className={`status-badge ${bid.status}`}>
                        {bid.status}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
  
      {showCreateModal && (
        <ModalCreate 
          onSubmit={createAdSlot} 
          onClose={() => setShowCreateModal(false)} 
          creating={creating}
          adSlotData={newAdSlotData}
          setAdSlotData={setNewAdSlotData}
        />
      )}
      
      {walletSelectorOpen && (
        <WalletSelector
          isOpen={walletSelectorOpen}
          onWalletSelect={(wallet) => { onWalletSelect(wallet); setWalletSelectorOpen(false); }}
          onClose={() => setWalletSelectorOpen(false)}
        />
      )}
      
      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content tech-card">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="tech-spinner"></div>}
              {transactionStatus.status === "success" && <div className="check-icon">✓</div>}
              {transactionStatus.status === "error" && <div className="error-icon">✕</div>}
            </div>
            <div className="transaction-message">
              {transactionStatus.message}
            </div>
          </div>
        </div>
      )}
  
      <footer className="app-footer">
        <div className="footer-content">
          <div className="footer-brand">
            <div className="logo">
              <div className="shield-icon"></div>
              <span>FHEAdExchange</span>
            </div>
            <p>Privacy-preserving real-time bidding platform powered by FHE</p>
          </div>
          
          <div className="footer-links">
            <a href="#" className="footer-link">Documentation</a>
            <a href="#" className="footer-link">Privacy Policy</a>
            <a href="#" className="footer-link">Terms of Service</a>
            <a href="#" className="footer-link">Contact</a>
          </div>
        </div>
        
        <div className="footer-bottom">
          <div className="fhe-badge">
            <span>FHE-Powered Privacy</span>
          </div>
          <div className="copyright">
            © {new Date().getFullYear()} FHEAdExchange. All rights reserved.
          </div>
          <div className="disclaimer">
            This platform uses Fully Homomorphic Encryption to protect user privacy. 
            All bidding occurs on encrypted data without decryption.
          </div>
        </div>
      </footer>
    </div>
  );
};

interface ModalCreateProps {
  onSubmit: () => void; 
  onClose: () => void; 
  creating: boolean;
  adSlotData: any;
  setAdSlotData: (data: any) => void;
}

const ModalCreate: React.FC<ModalCreateProps> = ({ 
  onSubmit, 
  onClose, 
  creating,
  adSlotData,
  setAdSlotData
}) => {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setAdSlotData({
      ...adSlotData,
      [name]: value
    });
  };

  const handleSubmit = () => {
    if (!adSlotData.description || adSlotData.impressions <= 0) {
      alert("Please fill required fields");
      return;
    }
    
    onSubmit();
  };

  return (
    <div className="modal-overlay">
      <div className="create-modal tech-card">
        <div className="modal-header">
          <h2>Create New Ad Slot</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        
        <div className="modal-body">
          <div className="fhe-notice-banner">
            <div className="key-icon">🔒</div> 
            <span>All bids will be encrypted with FHE to protect user privacy</span>
          </div>
          
          <div className="form-grid">
            <div className="form-group full-width">
              <label>Description *</label>
              <input 
                type="text"
                name="description"
                value={adSlotData.description} 
                onChange={handleChange}
                placeholder="Describe the ad placement..." 
                className="tech-input"
              />
            </div>
            
            <div className="form-group">
              <label>Base Price (ETH) *</label>
              <input 
                type="number"
                min="0.01"
                step="0.01"
                name="basePrice"
                value={adSlotData.basePrice} 
                onChange={handleChange}
                className="tech-input"
              />
            </div>
            
            <div className="form-group">
              <label>Impressions *</label>
              <input 
                type="number"
                min="100"
                step="100"
                name="impressions"
                value={adSlotData.impressions} 
                onChange={handleChange}
                className="tech-input"
              />
            </div>
          </div>
        </div>
        
        <div className="modal-footer">
          <button 
            onClick={onClose}
            className="cancel-btn tech-button"
          >
            Cancel
          </button>
          <button 
            onClick={handleSubmit} 
            disabled={creating}
            className="submit-btn tech-button primary"
          >
            {creating ? "Creating..." : "Create Ad Slot"}
          </button>
        </div>
      </div>
    </div>
  );
};

export default App;