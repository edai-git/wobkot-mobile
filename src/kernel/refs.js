function fget(fd) {
  return kview(fdt_ofiles).getBInt(fd * k_filedesc_sizeof, true);
}

function fput(fd, fp) {
  return kview(fdt_ofiles).setBInt(fd * k_filedesc_sizeof, fp, true);
}

function fhold(fp) {
  const f_count = kview(fp).getInt32(0x28, true);
  kview(fp).setInt32(0x28, f_count + 1, true);
}

function get_in6p_outputopts(fd) {
  const fp = fget(fd);
  const f_data = kview(fp).getBInt(0, true);
  const so_pcb = kview(f_data).getBInt(0x18, true);
  return kview(so_pcb).getBInt(k_in6p_outputopts, true);
}

function get_pktinfo_from_so(fd) {
  return kview(get_in6p_outputopts(fd)).getBInt(0x10, true);
}

function get_rthdr_from_so(fd) {
  return kview(get_in6p_outputopts(fd)).getBInt(k_ip6po_rthdr, true);
}

function remove_pktinfo_from_so(fd) {
  kview(get_in6p_outputopts(fd)).setBInt(0x10, 0, true);
}

function remove_rthdr_from_so(fd) {
  kview(get_in6p_outputopts(fd)).setBInt(k_ip6po_rthdr, 0, true);
}
