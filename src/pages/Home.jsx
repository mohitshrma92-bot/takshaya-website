import Navbar from "../components/Navbar";
import Hero from "../components/Hero";
import MarketplaceOverview from "../components/MarketplaceOverview";
import ManufacturerForm from "../components/ManufacturerForm";
import ToolOwnerForm from "../components/ToolOwnerForm";
import Footer from "../components/Footer";
import "../Styles/marketplace-home.css";

export default function Home() {
  return (
    <div className="tk-home">
      <Navbar />
      <main>
        <Hero />
        <MarketplaceOverview />
        <ManufacturerForm />
        <ToolOwnerForm />
      </main>
      <Footer />
    </div>
  );
}