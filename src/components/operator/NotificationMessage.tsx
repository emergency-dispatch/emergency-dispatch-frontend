import React from 'react';

/** §39.6: backend đặt mã sự cố ở đầu nội dung ("[SC-261118-0003] …") → tô đậm mã cho dễ đọc khi trao đổi. */
const CODE_PREFIX = /^\[(SC-[^\]]+)\]\s*/;

export const NotificationMessage: React.FC<{ message: string }> = ({ message }) => {
  const match = CODE_PREFIX.exec(message);
  if (!match) return <>{message}</>;
  return (
    <>
      <span className="font-mono-data font-semibold text-slate-700">{match[1]}</span> {message.slice(match[0].length)}
    </>
  );
};
