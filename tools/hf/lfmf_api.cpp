// A plain C entry point to NTIA's LFMF ground-wave model for WebAssembly:
// the basic transmission loss in dB, or NaN when the inputs are out of range.
#include <cmath>
#include "LFMF.h"

extern "C" double lfmf_loss(double h_tx, double h_rx, double f_mhz, double p_watt, double n_s, double d_km, double epsilon, double sigma, int pol) {
  ITS::Propagation::LFMF::Result r;
  auto rtn = ITS::Propagation::LFMF::LFMF(h_tx, h_rx, f_mhz, p_watt, n_s, d_km, epsilon, sigma, pol, r);
  return rtn == ITS::Propagation::LFMF::SUCCESS ? r.A_btl__db : NAN;
}
