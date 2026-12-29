import { getActiveLandingCampaign } from "@/lib/landing/getActiveLandingCampaign";
import CampaignPopup from "./CampaignPopup";

/** Pop-up brosur untuk halaman program/kelas publik (beranda lewat CampaignChrome). */
export default async function PopupCampaign() {
  const campaign = await getActiveLandingCampaign();
  return campaign?.brosurUrl ? <CampaignPopup campaign={campaign} /> : null;
}
