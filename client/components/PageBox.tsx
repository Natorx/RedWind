/* @Date:2026.5.27

 */
type PageBoxProps = {
  children: React.ReactNode;
};
const PageBox: React.FC<PageBoxProps> = ({ children }) => {
  return (
    <div className="page-box h-full bg-gradient-to-br from-red-950 to-neutral-900 overflow-y-scroll scroll-none">
      {children}
    </div>
  );
};
export default PageBox;
