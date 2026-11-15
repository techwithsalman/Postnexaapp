'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AppLayout } from '@/components/layout/AppLayout';
import { AiVideoCaptionModal } from '@/components/ai/AiVideoCaptionModal';
import { Sparkles } from 'lucide-react';
import {
  FileImage,
  Upload,
  Search,
  Filter,
  Trash2,
  ExternalLink,
  PlusCircle,
  Palette,
  Film,
  Image as ImageIcon,
  Clock,
  HardDrive,
  CheckCircle2,
  AlertCircle,
  X,
} from 'lucide-react';

interface MediaAssetItem {
  id: string;
  filename: string;
  originalName: string;
  mimeType: string;
  size: number;
  url: string;
  thumbnailUrl: string | null;
  displayUrl: string;
  width: number | null;
  height: number | null;
  duration: number | null;
  createdAt: string;
  postsCount: number;
}

export default function MediaLibraryPage() {
  const router = useRouter();
  const [mediaItems, setMediaItems] = useState<MediaAssetItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedType, setSelectedType] = useState<'all' | 'image' | 'video'>('all');
  const [sortBy, setSortBy] = useState('newest');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [stats, setStats] = useState({ totalAssets: 0, totalBytes: 0 });
  const [selectedVideoForAi, setSelectedVideoForAi] = useState<MediaAssetItem | null>(null);
  const [isAiVideoModalOpen, setIsAiVideoModalOpen] = useState(false);

  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    fetchMedia();
  }, [selectedType, sortBy, page]);

  const fetchMedia = async () => {
    setIsLoading(true);
    setErrorMessage('');
    try {
      let url = `/api/media?page=${page}&limit=24&type=${selectedType}&sortBy=${sortBy}`;
      if (searchQuery.trim()) {
        url += `&search=${encodeURIComponent(searchQuery.trim())}`;
      }
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        setMediaItems(data.media || []);
        if (data.pagination) {
          setTotalPages(data.pagination.totalPages || 1);
        }
        if (data.stats) {
          setStats(data.stats);
        }
      }
    } catch (err: any) {
      console.error('Failed to fetch media:', err);
      setErrorMessage('Failed to load media assets.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    fetchMedia();
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploading(true);
    setUploadProgress(`Uploading ${file.name} to R2 storage...`);
    try {
      const formData = new FormData();
      formData.append('file', file);

      const res = await fetch('/api/upload', {
        method: 'POST',
        body: formData,
      });

      if (res.ok) {
        fetchMedia();
      } else {
        const errData = await res.json();
        alert(errData?.error || 'Failed to upload media asset.');
      }
    } catch (err) {
      console.error('Upload error:', err);
      alert('Network error while uploading asset.');
    } finally {
      setIsUploading(false);
      setUploadProgress(null);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      const res = await fetch(`/api/media/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setMediaItems((prev) => prev.filter((m) => m.id !== id));
        setDeleteId(null);
      } else {
        const data = await res.json();
        alert(data?.error || 'Failed to delete asset.');
      }
    } catch (err) {
      console.error('Delete error:', err);
    }
  };

  const handleCreatePostWithMedia = (item: MediaAssetItem) => {
    const draft = {
      mediaFile: {
        id: item.id,
        url: item.displayUrl,
        thumbnailUrl: item.thumbnailUrl,
        name: item.originalName,
        size: item.size,
        mimeType: item.mimeType,
      },
      masterCaption: '',
      syncCaptions: true,
    };

    if (typeof window !== 'undefined') {
      window.sessionStorage.setItem('smos:create-post-composer', JSON.stringify(draft));
    }

    router.push(`/create-post?mediaId=${item.id}`);
  };

  const formatFileSize = (bytes: number) => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  };

  return (
    <AppLayout>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        {/* Header Banner */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-6 rounded-2xl bg-white border border-slate-200/90 shadow-xs">
          <div className="space-y-1">
            <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight flex items-center gap-2.5">
              <FileImage className="w-7 h-7 text-[#F16A21]" />
              Workspace Media Library
            </h1>
            <p className="text-xs text-slate-500">
              Browse, search, and manage all images and videos stored in your Cloudflare R2 bucket.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-600">
              <HardDrive className="w-4 h-4 text-slate-400" />
              <span>{formatFileSize(stats.totalBytes)} stored</span>
              <span className="text-slate-300">•</span>
              <span>{stats.totalAssets} assets</span>
            </div>

            <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#F16A21] hover:bg-[#D95610] text-white text-xs font-bold shadow-xs cursor-pointer transition-all">
              <Upload className="w-4 h-4" />
              {isUploading ? 'Uploading...' : 'Upload Media'}
              <input type="file" accept="image/*,video/*" onChange={handleFileUpload} className="hidden" disabled={isUploading} />
            </label>
          </div>
        </div>

        {uploadProgress && (
          <div className="p-3 rounded-xl bg-orange-50 border border-orange-200 text-xs font-bold text-orange-800 animate-pulse flex items-center gap-2">
            <Upload className="w-4 h-4 animate-bounce" /> {uploadProgress}
          </div>
        )}

        {/* Filter and Search Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl bg-white border border-slate-200/90 shadow-2xs">
          {/* Type filters */}
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => { setSelectedType('all'); setPage(1); }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                selectedType === 'all' ? 'bg-[#F16A21] text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
              }`}
            >
              All Assets ({stats.totalAssets})
            </button>
            <button
              onClick={() => { setSelectedType('image'); setPage(1); }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                selectedType === 'image' ? 'bg-[#F16A21] text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5" /> Images
            </button>
            <button
              onClick={() => { setSelectedType('video'); setPage(1); }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                selectedType === 'video' ? 'bg-[#F16A21] text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
              }`}
            >
              <Film className="w-3.5 h-3.5" /> Videos
            </button>
          </div>

          {/* Search & Sort */}
          <div className="flex items-center gap-2.5">
            <form onSubmit={handleSearchSubmit} className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search by file name..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500 transition-all"
              />
            </form>

            <select
              value={sortBy}
              onChange={(e) => { setSortBy(e.target.value); setPage(1); }}
              className="text-xs font-semibold px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500"
            >
              <option value="newest">Newest First</option>
              <option value="oldest">Oldest First</option>
              <option value="size">Largest Size</option>
            </select>
          </div>
        </div>

        {/* Media Grid */}
        {isLoading ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4 py-8">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div key={i} className="aspect-square rounded-2xl bg-slate-100 animate-pulse border border-slate-200" />
            ))}
          </div>
        ) : mediaItems.length === 0 ? (
          <div className="p-12 text-center rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50/50 space-y-3">
            <div className="w-12 h-12 rounded-full bg-orange-100 text-[#F16A21] flex items-center justify-center mx-auto">
              <FileImage className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-bold text-slate-800">No media assets found</h3>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              {searchQuery ? 'No media files match your search criteria.' : 'Upload your first image or video to start building your social library.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
            {mediaItems.map((item) => {
              const isVideo = item.mimeType.startsWith('video/');
              return (
                <div
                  key={item.id}
                  className="group relative rounded-xl border border-slate-200/90 bg-white hover:border-orange-300 hover:shadow-md transition-all overflow-hidden flex flex-col justify-between"
                >
                  {/* Media Thumbnail Container */}
                  <div className="relative aspect-square bg-slate-100 flex items-center justify-center overflow-hidden">
                    {isVideo ? (
                      <div className="w-full h-full flex flex-col items-center justify-center bg-slate-900 text-slate-400">
                        <Film className="w-8 h-8 text-orange-400 mb-1" />
                        <span className="text-[10px] font-bold text-slate-300">VIDEO</span>
                      </div>
                    ) : (
                      <img
                        src={item.displayUrl}
                        alt={item.originalName}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        loading="lazy"
                      />
                    )}

                    {/* Actions Overlay on Hover */}
                    <div className="absolute inset-0 bg-slate-900/60 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center gap-1.5 p-2">
                      <button
                        onClick={() => handleCreatePostWithMedia(item)}
                        className="w-full px-2 py-1.5 rounded-lg bg-[#F16A21] hover:bg-[#D95610] text-white text-[11px] font-bold flex items-center justify-center gap-1 transition-colors"
                      >
                        <PlusCircle className="w-3.5 h-3.5" /> Create Post
                      </button>
                      {isVideo && (
                        <button
                          onClick={() => {
                            setSelectedVideoForAi(item);
                            setIsAiVideoModalOpen(true);
                          }}
                          className="w-full px-2 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-[11px] font-bold flex items-center justify-center gap-1 transition-colors shadow-2xs"
                        >
                          <Sparkles className="w-3.5 h-3.5" /> AI Captions
                        </button>
                      )}

                      <button
                        onClick={() => router.push(`/studio`)}
                        className="w-full px-2 py-1.5 rounded-lg bg-white/90 hover:bg-white text-slate-900 text-[11px] font-bold flex items-center justify-center gap-1 transition-colors"
                      >
                        <Palette className="w-3.5 h-3.5 text-orange-600" /> In Studio
                      </button>

                      <button
                        onClick={() => setDeleteId(item.id)}
                        className="p-1 rounded-md text-red-300 hover:text-white hover:bg-red-600/80 transition-colors mt-0.5"
                        title="Delete asset"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {/* Posts badge */}
                    {item.postsCount > 0 && (
                      <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded text-[9px] font-bold bg-white/90 text-slate-700 shadow-2xs">
                        {item.postsCount} post{item.postsCount > 1 ? 's' : ''}
                      </span>
                    )}
                  </div>

                  {/* Info Footer */}
                  <div className="p-2 space-y-0.5">
                    <p className="text-[11px] font-bold text-slate-900 truncate" title={item.originalName}>
                      {item.originalName}
                    </p>
                    <div className="flex items-center justify-between text-[10px] text-slate-500">
                      <span>{formatFileSize(item.size)}</span>
                      <span>{new Date(item.createdAt).toLocaleDateString()}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Delete Confirmation Modal */}
        {deleteId && (
          <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="w-full max-w-sm rounded-2xl bg-white border border-slate-200 shadow-xl p-6 space-y-4">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Trash2 className="w-5 h-5 text-red-600" /> Confirm Deletion
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Are you sure you want to permanently delete this media asset from Cloudflare R2?
              </p>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  onClick={() => setDeleteId(null)}
                  className="px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  onClick={() => handleDelete(deleteId)}
                  className="px-3 py-1.5 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-lg shadow-xs"
                >
                  Delete Asset
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
      <AiVideoCaptionModal
        isOpen={isAiVideoModalOpen}
        onClose={() => {
          setIsAiVideoModalOpen(false);
          setSelectedVideoForAi(null);
        }}
        initialPlatform="INSTAGRAM"
        initialVideos={
          selectedVideoForAi
            ? [
                {
                  id: selectedVideoForAi.id,
                  mediaAssetId: selectedVideoForAi.id,
                  videoUrl: selectedVideoForAi.displayUrl || selectedVideoForAi.url,
                  name: selectedVideoForAi.originalName,
                  size: selectedVideoForAi.size,
                  mimeType: selectedVideoForAi.mimeType,
                  thumbnailUrl: selectedVideoForAi.thumbnailUrl || undefined,
                },
              ]
            : []
        }
      />
    </AppLayout>
  );
}
